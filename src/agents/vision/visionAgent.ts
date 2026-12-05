import { DrawingUtils, FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import type { EventBus } from '../../core/eventBus';
import { DEFAULT_SETTINGS } from '../../core/config';
import { BlinkDetector, type DetectorEvent } from './blinkDetector';
import { Calibrator, type CalibrationStatus } from './calibrator';
import { SimulatedParticipant, type SimProfile, type SimProfileId } from './simulatedParticipant';
import { drawSimulatedFace } from './simulatedFace';
import { seededRng } from '../../core/random';

export interface VisionStatus {
  camera: 'off' | 'starting' | 'on' | 'error';
  model: 'idle' | 'loading' | 'ready' | 'error';
  error: string;
  faceFound: boolean;
  offAxis: boolean;
  tracked: boolean;
  positionOk: boolean;
  faceWidth: number;
  left: number;
  right: number;
  /** Share of the last 30 frames in which a face was found (0..1). */
  stability: number;
  brightness: number;
  fps: number;
  threshold: number;
  calibration: CalibrationStatus;
  calibrated: boolean;
  armed: boolean;
  /** True while the source is a simulated participant (demo mode) instead of the webcam. */
  simulated: boolean;
  simProfile: SimProfileId | '';
}

export interface SimulationOptions { profile?: SimProfileId; seed?: number; override?: Partial<SimProfile>; awayBudgetMs?: number }

/** One measured frame, from the camera or from the simulation. */
interface MeasuredFrame { faceFound: boolean; offAxis: boolean; faceWidth: number; left: number; right: number; earLeft?: number; earRight?: number }

/** Eyelid landmarks (MediaPipe face mesh): corner, upper, upper, corner, lower, lower. Subject's own left/right. */
const LID = { left: [362, 385, 387, 263, 373, 380], right: [33, 160, 158, 133, 153, 144] } as const;
type Pt = { x: number; y: number };
/** Eye aspect ratio: how open the lids are relative to the eye's width (about 0.25-0.35 open, under 0.12 shut). */
function eyeAspect(lm: readonly Pt[], idx: readonly number[], aspect: number): number | undefined {
  const p = idx.map((i) => lm[i]);
  if (p.some((q) => !q)) return undefined;
  const d = (a: Pt, b: Pt) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);
  const [p1, p2, p3, p4, p5, p6] = p as Pt[];
  const w = d(p1!, p4!);
  return w > 0 ? (d(p2!, p6!) + d(p3!, p5!)) / (2 * w) : undefined;
}

/** Friendly text for the ways a webcam request can fail. Pure, so it is unit-tested. */
export function describeCameraError(err: unknown): string {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return 'Camera permission was denied. Allow camera access for this page in your browser, then try again.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError')
    return 'No camera was found. Connect a webcam and try again.';
  if (name === 'NotReadableError' || name === 'AbortError')
    return 'The camera is busy. Close other apps that use it (Zoom, Teams, the Camera app) and try again.';
  return 'The camera could not be started. Check the connection and try again.';
}

const MODEL_URL = `${import.meta.env.BASE_URL}mediapipe/face_landmarker.task`;
const WASM_URL = `${import.meta.env.BASE_URL}mediapipe/wasm`;
const IDLE_CAL: CalibrationStatus = { state: 'idle', progress: 0, hint: '' };

/**
 * Vision Agent: perceives the participant. Owns the webcam and MediaPipe, draws the tracking
 * overlay, and reports what it sees as events. It never decides what a blink MEANS for the game.
 */
export class VisionAgent {
  readonly video = document.createElement('video');
  readonly canvas = document.createElement('canvas');

  private cfg = DEFAULT_SETTINGS.blink;
  private detector = new BlinkDetector(this.cfg);
  private calibrator = new Calibrator(this.cfg);
  private landmarker: FaceLandmarker | null = null;
  private stream: MediaStream | null = null;
  private raf = 0;
  private running = false;
  private lastVideoTime = -1;
  private calibrating = false;
  private armed = false;
  private history: boolean[] = [];
  private frames = 0;
  private fpsStamp = 0;
  private lightStamp = 0;
  private openStamp = 0;
  private lastPublish = 0;
  /** Demo mode: a simulated participant stands in for the webcam. */
  private sim: SimulatedParticipant | null = null;
  private simTimer = 0;
  private simNow = 0;
  private lightCanvas = document.createElement('canvas');
  private listeners = new Set<() => void>();
  private status: VisionStatus = {
    camera: 'off', model: 'idle', error: '', faceFound: false, offAxis: false, tracked: false,
    positionOk: false, faceWidth: 0, left: 0, right: 0, stability: 0, brightness: 0, fps: 0,
    threshold: this.cfg.threshold, calibration: IDLE_CAL, calibrated: false, armed: false,
    simulated: false, simProfile: '',
  };

  constructor(private bus: EventBus) {
    this.video.muted = true;
    this.video.playsInline = true;
    this.lightCanvas.width = 16;
    this.lightCanvas.height = 12;
    this.setVisible(false);
    // A simulated participant is frightened by what happens on screen, like a person would be. It only
    // listens to the bus; the horror event library is not imported here.
    bus.on('HORROR_EVENT_STARTED', ({ durationMs }) => {
      this.sim?.scare(Math.min(2, Math.max(0.4, durationMs / 4000)));
    });
  }

  /**
   * Chooses the source of frames: a simulated participant (options) or the webcam (null). Only possible
   * while the source is off. Returns false when it is not.
   */
  useSimulation(opts: SimulationOptions | null): boolean {
    if (this.running || this.status.camera === 'starting') return false;
    this.sim = opts ? new SimulatedParticipant(this.cfg, seededRng(opts.seed ?? Date.now()), { profile: opts.profile, override: opts.override, awayBudgetMs: opts.awayBudgetMs }) : null;
    this.set({ simulated: !!this.sim, simProfile: this.sim?.profile.id ?? '' }, true);
    return true;
  }

  /**
   * Processes one simulated frame at time `t` (ms). A timer calls this about 30 times a second while the
   * simulation runs; tests call it directly with times they control.
   */
  stepSimulation(t: number): void {
    const sim = this.sim;
    if (!sim || !this.running) return;
    this.simNow = t;
    const f = sim.frame(t);
    if (!this.processFrame(t, f)) return;
    const ctx = this.canvas.getContext('2d');
    if (ctx) drawSimulatedFace(ctx, this.canvas.width, this.canvas.height, f, this.detector.getThreshold());
  }

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => { this.listeners.delete(l); };
  };
  getSnapshot = (): VisionStatus => this.status;

  /** Loads the face model, then asks for the camera. Must be called from a click (user gesture). */
  async start(): Promise<void> {
    if (this.running || this.status.camera === 'starting') return;
    if (this.sim) { this.startSimulation(); return; }
    this.set({ camera: 'starting', error: '' }, true);
    try {
      await this.ensureModel();
    } catch (err) {
      console.error('[Vision] model load failed', err);
      this.set({ camera: 'error', model: 'error',
        error: 'The face-tracking model could not be loaded. Run "npm run setup" once with internet access, then reload.' }, true);
      return;
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }, audio: false,
      });
      this.video.srcObject = this.stream;
      await this.video.play();
    } catch (err) {
      this.releaseCamera();
      const message = describeCameraError(err);
      this.set({ camera: 'error', error: message }, true);
      this.bus.emit('CAMERA_ERROR', { message });
      return;
    }
    this.canvas.width = this.video.videoWidth || 640;
    this.canvas.height = this.video.videoHeight || 480;
    this.running = true;
    this.lastVideoTime = -1;
    this.setVisible(true);
    this.set({ camera: 'on' }, true);
    this.raf = requestAnimationFrame(this.loop);
  }

  private startSimulation(): void {
    this.canvas.width = 640;
    this.canvas.height = 480;
    this.running = true;
    this.simNow = performance.now();
    this.setVisible(true);
    this.set({ camera: 'on', error: '' }, true);
    this.simTimer = window.setInterval(() => this.stepSimulation(performance.now()), 33);
  }

  /** Turns the camera fully off. The status shows camera: off. */
  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    if (this.simTimer) { window.clearInterval(this.simTimer); this.simTimer = 0; }
    this.sim?.end();
    this.releaseCamera();
    this.setVisible(false);
    this.calibrating = false;
    this.armed = false;
    this.detector.reset();
    this.calibrator.reset();
    this.history = [];
    this.set({
      camera: 'off', error: '', faceFound: false, offAxis: false, tracked: false, positionOk: false,
      faceWidth: 0, left: 0, right: 0, stability: 0, calibration: IDLE_CAL, calibrated: false,
      armed: false, threshold: this.cfg.threshold, fps: 0,
    }, true);
  }

  startCalibration(): void {
    this.calibrator.reset();
    this.detector.setThreshold(this.cfg.threshold);
    this.calibrating = true;
    this.set({ calibration: { state: 'collecting', progress: 0, hint: 'Hold still, eyes open.' }, calibrated: false }, true);
  }

  /** From now on a confirmed blink is reported as BLINK_CONFIRMED. */
  arm(): void {
    this.detector.reset();
    this.sim?.begin(this.simNow);
    this.armed = true;
    this.set({ armed: true }, true);
  }
  disarm(): void {
    this.sim?.end();
    this.armed = false;
    this.set({ armed: false }, true);
  }

  // ---------------------------------------------------------------- internals

  private async ensureModel(): Promise<void> {
    if (this.landmarker) return;
    this.set({ model: 'loading' }, true);
    const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
    const make = (delegate: 'GPU' | 'CPU') =>
      FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true,
      });
    try { this.landmarker = await make('GPU'); } catch { this.landmarker = await make('CPU'); }
    this.set({ model: 'ready' }, true);
  }

  private releaseCamera(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  private setVisible(on: boolean): void {
    const v = on ? 'visible' : 'hidden';
    this.video.style.visibility = v;
    this.canvas.style.visibility = v;
  }

  private loop = (): void => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.loop);
    const v = this.video;
    if (v.readyState < 2 || v.currentTime === this.lastVideoTime || !this.landmarker) return;
    this.lastVideoTime = v.currentTime;
    const t = performance.now();
    const result = this.landmarker.detectForVideo(v, t);

    const lm = result.faceLandmarks[0];
    const shapes = result.faceBlendshapes?.[0]?.categories ?? [];
    const score = (name: string) => shapes.find((c) => c.categoryName === name)?.score ?? 0;
    const left = lm ? score('eyeBlinkLeft') : 0;
    const right = lm ? score('eyeBlinkRight') : 0;

    let faceWidth = 0;
    let offAxis = false;
    if (lm) {
      const a = lm[234], b = lm[454], nose = lm[1];
      if (a && b && nose) {
        faceWidth = Math.abs(b.x - a.x);
        const yaw = faceWidth > 0 ? (nose.x - (a.x + b.x) / 2) / faceWidth : 0;
        offAxis = Math.abs(yaw) > this.cfg.maxOffAxisYaw;
      }
    }
    const aspect = v.videoHeight > 0 ? v.videoWidth / v.videoHeight : 4 / 3;
    const earLeft = lm ? eyeAspect(lm, LID.left, aspect) : undefined;
    const earRight = lm ? eyeAspect(lm, LID.right, aspect) : undefined;
    if (!this.processFrame(t, { faceFound: !!lm, offAxis, faceWidth, left, right, earLeft, earRight })) return;
    this.draw(lm, left, right);
  };

  /**
   * Everything that happens to one measured frame: tracking statistics, the blink detector, the events,
   * calibration, the status. The camera and the simulation both end up here, so a simulated participant is
   * judged by exactly the same rules as a real one. Returns false when an event handler (for example the
   * blink fast path) has stopped the source, so the caller must not draw.
   */
  private processFrame(t: number, m: MeasuredFrame): boolean {
    const { faceFound, offAxis, faceWidth, left, right, earLeft, earRight } = m;
    const positionOk = faceFound && faceWidth >= this.cfg.minFaceWidth && faceWidth <= this.cfg.maxFaceWidth;

    this.trackStats(t, faceFound);
    const events = this.detector.process({ t, faceFound, offAxis, left, right, earLeft, earRight });
    this.forward(events, t, left, right);
    if (!this.running) return false;

    let justCalibrated = false;
    let cal = this.status.calibration;
    let calibrated = this.status.calibrated;
    let threshold = this.status.threshold;
    if (this.calibrating) {
      const problem = !faceFound ? 'No face detected. Look at the camera.'
        : offAxis ? 'Face the camera directly.'
        : faceWidth < this.cfg.minFaceWidth ? 'Move closer to the camera.'
        : faceWidth > this.cfg.maxFaceWidth ? 'Move back from the camera.'
        : this.status.brightness < 45 ? 'Too dark. Turn on a light.'
        : this.status.brightness > 215 ? 'Too bright. Reduce the glare behind you.' : '';
      cal = this.calibrator.add(t, faceFound && !offAxis && positionOk && problem === '', left, right, problem, earLeft, earRight);
      const res = this.calibrator.getResult();
      if (res && cal.state === 'done') {
        this.calibrating = false;
        this.detector.calibrate({
          thresholdLeft: res.thresholdLeft, thresholdRight: res.thresholdRight, earLeft: res.earLeft, earRight: res.earRight,
          baselineLeft: res.baselineLeft, baselineRight: res.baselineRight,
        });
        threshold = res.threshold;
        calibrated = true;
        justCalibrated = true;
        this.bus.emit('CALIBRATION_COMPLETE', {
          baselineLeft: res.baselineLeft, baselineRight: res.baselineRight, threshold: res.threshold,
        });
      }
    }

    this.set({
      faceFound, offAxis, positionOk, faceWidth, left, right, tracked: this.detector.isTracked,
      calibration: cal, calibrated, threshold,
    }, justCalibrated); // finishing calibration is a milestone, so it is published at once, not on the 10 per second schedule
    return true;
  }

  private forward(events: DetectorEvent[], t: number, left: number, right: number): void {
    for (const e of events) {
      switch (e.type) {
        case 'FACE_DETECTED': this.bus.emit('FACE_DETECTED', { confidence: this.status.stability }); break;
        case 'TRACKING_LOST': this.bus.emit('TRACKING_LOST', { reason: e.reason }); break;
        case 'EYES_OPEN':
          if (t - this.openStamp >= 100) { // throttle: 10 per second is plenty for the bus
            this.openStamp = t;
            this.bus.emit('EYES_OPEN', { left: e.left, right: e.right, confidence: this.status.stability });
          }
          break;
        case 'EYES_CLOSED_CANDIDATE': this.bus.emit('EYES_CLOSED_CANDIDATE', { frames: e.frames, durationMs: e.durationMs }); break;
        case 'BLINK_CONFIRMED':
          if (this.armed) this.bus.emit('BLINK_CONFIRMED', { atMs: e.atMs, left, right, eye: e.eye, how: e.how });
          break;
      }
    }
  }

  private trackStats(t: number, faceFound: boolean): void {
    this.history.push(faceFound);
    if (this.history.length > 30) this.history.shift();
    this.frames++;
    if (t - this.fpsStamp >= 1000) {
      this.status = { ...this.status, fps: Math.round((this.frames * 1000) / (t - this.fpsStamp || 1)) };
      this.frames = 0; this.fpsStamp = t;
    }
    if (t - this.lightStamp >= 500) {
      this.lightStamp = t;
      this.status = { ...this.status, brightness: this.sim ? 128 : this.measureBrightness() };
    }
    const found = this.history.filter(Boolean).length;
    this.status = { ...this.status, stability: found / this.history.length };
  }

  private measureBrightness(): number {
    const ctx = this.lightCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return 0;
    ctx.drawImage(this.video, 0, 0, 16, 12);
    const d = ctx.getImageData(0, 0, 16, 12).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;
    return Math.round(sum / (d.length / 4));
  }

  private draw(lm: ReturnType<FaceLandmarker['detectForVideo']>['faceLandmarks'][number] | undefined, left: number, right: number): void {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (!lm) return;
    const du = new DrawingUtils(ctx);
    const thr = this.detector.getThreshold();
    const eyeColor = (s: number) => (s >= thr ? '#ff3b30' : '#b6ff3c');
    du.drawConnectors(lm, FaceLandmarker.FACE_LANDMARKS_FACE_OVAL, { color: 'rgba(182,255,60,0.35)', lineWidth: 1 });
    du.drawConnectors(lm, FaceLandmarker.FACE_LANDMARKS_LEFT_EYE, { color: eyeColor(left), lineWidth: 2 });
    du.drawConnectors(lm, FaceLandmarker.FACE_LANDMARKS_RIGHT_EYE, { color: eyeColor(right), lineWidth: 2 });
    du.drawConnectors(lm, FaceLandmarker.FACE_LANDMARKS_LEFT_IRIS, { color: '#d9e4d0', lineWidth: 1 });
    du.drawConnectors(lm, FaceLandmarker.FACE_LANDMARKS_RIGHT_IRIS, { color: '#d9e4d0', lineWidth: 1 });
  }

  /** Update the status. UI updates are limited to ~10 per second unless forced. */
  private set(patch: Partial<VisionStatus>, force = false): void {
    this.status = { ...this.status, ...patch };
    const now = performance.now();
    if (!force && now - this.lastPublish < 100) return;
    this.lastPublish = now;
    this.status = { ...this.status };
    this.listeners.forEach((l) => l());
  }
}
