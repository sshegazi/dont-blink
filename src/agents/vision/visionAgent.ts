import { DrawingUtils, FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import type { EventBus } from '../../core/eventBus';
import { DEFAULT_SETTINGS } from '../../core/config';
import { BlinkDetector, type DetectorEvent } from './blinkDetector';
import { Calibrator, type CalibrationStatus } from './calibrator';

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

const MODEL_URL = '/mediapipe/face_landmarker.task';
const WASM_URL = '/mediapipe/wasm';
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
  private lightCanvas = document.createElement('canvas');
  private listeners = new Set<() => void>();
  private status: VisionStatus = {
    camera: 'off', model: 'idle', error: '', faceFound: false, offAxis: false, tracked: false,
    positionOk: false, faceWidth: 0, left: 0, right: 0, stability: 0, brightness: 0, fps: 0,
    threshold: this.cfg.threshold, calibration: IDLE_CAL, calibrated: false, armed: false,
  };

  constructor(private bus: EventBus) {
    this.video.muted = true;
    this.video.playsInline = true;
    this.lightCanvas.width = 16;
    this.lightCanvas.height = 12;
    this.setVisible(false);
  }

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => { this.listeners.delete(l); };
  };
  getSnapshot = (): VisionStatus => this.status;

  /** Loads the face model, then asks for the camera. Must be called from a click (user gesture). */
  async start(): Promise<void> {
    if (this.running || this.status.camera === 'starting') return;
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

  /** Turns the camera fully off. The status shows camera: off. */
  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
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
    this.armed = true;
    this.set({ armed: true }, true);
  }
  disarm(): void {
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
    const faceFound = !!lm;
    const positionOk = faceFound && faceWidth >= this.cfg.minFaceWidth && faceWidth <= this.cfg.maxFaceWidth;

    this.trackStats(t, faceFound);
    const events = this.detector.process({ t, faceFound, offAxis, left, right });
    this.forward(events, t, left, right);
    if (!this.running) return; // an event handler (e.g. the blink fast path) may have stopped the camera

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
      cal = this.calibrator.add(t, faceFound && !offAxis && positionOk && problem === '', left, right, problem);
      const res = this.calibrator.getResult();
      if (res && cal.state === 'done') {
        this.calibrating = false;
        this.detector.setThreshold(res.threshold);
        threshold = res.threshold;
        calibrated = true;
        this.bus.emit('CALIBRATION_COMPLETE', {
          baselineLeft: res.baselineLeft, baselineRight: res.baselineRight, threshold: res.threshold,
        });
      }
    }

    this.draw(lm, left, right);
    this.set({
      faceFound, offAxis, positionOk, faceWidth, left, right, tracked: this.detector.isTracked,
      calibration: cal, calibrated, threshold,
    });
  };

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
          if (this.armed) this.bus.emit('BLINK_CONFIRMED', { atMs: e.atMs, left, right });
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
      this.status = { ...this.status, brightness: this.measureBrightness() };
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
