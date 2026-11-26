import type { Settings } from '../../core/config';

export type BlinkConfig = Settings['blink'];

/** One processed camera frame, already reduced to what the detector needs. */
export interface Frame {
  /** Timestamp in ms on a monotonic clock. */
  t: number;
  faceFound: boolean;
  /** Head turned too far for eye scores to be trusted. */
  offAxis: boolean;
  /** Eye-closure scores from the face model, 0 (open) to 1 (closed). */
  left: number;
  right: number;
  /**
   * Eye aspect ratio from the eyelid landmarks (height / width of the eye opening), when available.
   * It reacts on the very frame the lid moves, where the model's score lags and smooths fast blinks.
   */
  earLeft?: number;
  earRight?: number;
}

export type DetectorEvent =
  | { type: 'FACE_DETECTED' }
  | { type: 'TRACKING_LOST'; reason: 'no_face' | 'off_axis' }
  | { type: 'EYES_OPEN'; left: number; right: number }
  | { type: 'EYES_CLOSED_CANDIDATE'; frames: number; durationMs: number }
  | { type: 'BLINK_CONFIRMED'; atMs: number; left: number; right: number; eye: 'left' | 'right' | 'both'; how: BlinkHow };

/** Which rule caught it (shown in the Control Center, useful when tuning). */
export type BlinkHow = 'held' | 'deep' | 'fast' | 'lid';

/** What the detector knows about one eye: its calibrated thresholds and its recent open level. */
interface Eye {
  threshold: number;
  /** Calibrated open-eye aspect ratio (null until calibration measured it). */
  earOpen: number | null;
  /** Rolling level of this eye's score while open (adapts to light, squint, head pitch). */
  baseline: number | null;
  prev: number;
}

/**
 * Turns a stream of frames into blink decisions. Pure logic: no camera, no DOM, fully testable.
 *
 * Every kind of blink counts, including a wink: each eye is judged on its own and EITHER eye
 * closing is a blink (cfg.winks). An eye counts as closed on a frame when any of these holds:
 *  - its score is at or above its calibrated threshold;
 *  - its score jumped at least cfg.jump above its own recent open level, quickly (a fast blink the
 *    face model only reports as a partial spike);
 *  - its eyelid gap (aspect ratio) dropped below cfg.earClosed of its calibrated open size.
 * The blink is confirmed after cfg.minFrames closed frames (ONE when the camera is slow, frames more than
 * SLOW_FRAME_MS apart: a whole blink fits between two frames then) and cfg.minDurationMs, or on the
 * very first frame when the closure is unmistakable (deep: well past the threshold, or the lids
 * nearly together). A single slightly noisy frame is not enough.
 *
 * Never a blink: no face, head turned away, the first frames after the face (re)appears, and a slow
 * drift (looking down, squinting): the open level follows slow changes, so only quick closures count.
 * Losing the face, even for one frame, resets a closure in progress.
 */
/** Frames further apart than this (under 20 fps) are a slow camera: a single closed frame confirms a blink. */
export const SLOW_FRAME_MS = 50;

export class BlinkDetector {
  private eyes: { left: Eye; right: Eye };
  private tracked = false;
  private settle = 0;
  private lostSince: number | null = null;
  private closedFrames = 0;
  private closedStart = 0;
  private confirmed = false;
  /** When the previous usable frame arrived (to know how slow the camera is running right now). */
  private lastFrameT: number | null = null;

  constructor(private cfg: BlinkConfig) {
    const eye = (): Eye => ({ threshold: cfg.threshold, earOpen: null, baseline: null, prev: 0 });
    this.eyes = { left: eye(), right: eye() };
  }

  /** Same threshold for both eyes (before calibration, or a manual setting). */
  setThreshold(t: number) { this.eyes.left.threshold = t; this.eyes.right.threshold = t; }
  /** Per-eye calibration: thresholds, open eyelid sizes and open levels measured for this visitor. */
  calibrate(c: { thresholdLeft: number; thresholdRight: number; earLeft: number | null; earRight: number | null; baselineLeft: number; baselineRight: number }) {
    Object.assign(this.eyes.left, { threshold: c.thresholdLeft, earOpen: c.earLeft, baseline: c.baselineLeft });
    Object.assign(this.eyes.right, { threshold: c.thresholdRight, earOpen: c.earRight, baseline: c.baselineRight });
  }
  getThreshold() { return Math.min(this.eyes.left.threshold, this.eyes.right.threshold); }
  get isTracked() { return this.tracked; }

  /** Forget the run state (calibration is kept). Call when a run is armed so nothing carries over. */
  reset() {
    this.tracked = false; this.settle = 0; this.lostSince = null;
    this.closedFrames = 0; this.closedStart = 0; this.confirmed = false; this.lastFrameT = null;
    for (const e of [this.eyes.left, this.eyes.right]) e.prev = e.baseline ?? 0;
  }

  /** Is this eye closed on this frame, and how clearly? */
  private judge(e: Eye, score: number, ear: number | undefined): { closed: boolean; deep: boolean; how: BlinkHow } {
    const c = this.cfg;
    const base = e.baseline ?? score;
    const rise = score - base;
    const quick = score - e.prev >= c.jump * 0.5 || this.closedFrames > 0; // the jump started fast (or a closure is under way)
    const lid = e.earOpen && ear !== undefined ? ear / e.earOpen : 1;
    if (lid <= c.earClosed) return { closed: true, deep: lid <= c.earClosed * 0.7, how: 'lid' };
    if (score >= e.threshold) return { closed: true, deep: score >= e.threshold + c.deepMargin, how: 'held' };
    if (rise >= c.jump && quick) return { closed: true, deep: rise >= c.jump + c.deepMargin, how: 'fast' };
    return { closed: false, deep: false, how: 'held' };
  }

  process(f: Frame): DetectorEvent[] {
    const events: DetectorEvent[] = [];
    const usable = f.faceFound && !f.offAxis;

    if (!usable) {
      this.closedFrames = 0;
      this.settle = 0;
      if (this.tracked) {
        this.lostSince ??= f.t;
        if (f.t - this.lostSince >= this.cfg.trackingGraceMs) {
          this.tracked = false;
          events.push({ type: 'TRACKING_LOST', reason: f.faceFound ? 'off_axis' : 'no_face' });
        }
      }
      return events;
    }

    this.lostSince = null;
    // How far apart the camera frames are right now. A blink keeps the eyes shut for ~100-150 ms: at 20+ fps that is
    // two or more frames, but on a busy laptop (11 fps seen in a playtest) it is ONE frame. Then one closed frame counts.
    const gap = this.lastFrameT === null ? 0 : f.t - this.lastFrameT;
    this.lastFrameT = f.t;
    const slowCamera = gap > SLOW_FRAME_MS;
    this.settle++;
    if (this.settle < this.cfg.settleFrames) { this.remember(f, false, false); return events; } // first frames after (re)appearing are unreliable
    if (!this.tracked) {
      this.tracked = true;
      events.push({ type: 'FACE_DETECTED' });
    }

    const L = this.judge(this.eyes.left, f.left, f.earLeft);
    const R = this.judge(this.eyes.right, f.right, f.earRight);
    const closed = this.cfg.winks ? L.closed || R.closed : L.closed && R.closed;
    this.remember(f, L.closed, R.closed);
    if (!closed) {
      this.closedFrames = 0;
      events.push({ type: 'EYES_OPEN', left: f.left, right: f.right });
      return events;
    }

    if (this.closedFrames === 0) this.closedStart = f.t;
    this.closedFrames++;
    const durationMs = f.t - this.closedStart;
    events.push({ type: 'EYES_CLOSED_CANDIDATE', frames: this.closedFrames, durationMs });
    const deep = (L.closed && L.deep) || (R.closed && R.deep);
    const held = this.closedFrames >= (slowCamera ? 1 : this.cfg.minFrames) && durationMs >= this.cfg.minDurationMs;
    if (!this.confirmed && (deep || held)) {
      this.confirmed = true;
      const eye = L.closed && R.closed ? 'both' : L.closed ? 'left' : 'right';
      const how = deep ? (L.closed && L.deep ? L.how : R.how) : (L.closed ? L.how : R.how);
      events.push({ type: 'BLINK_CONFIRMED', atMs: f.t, left: f.left, right: f.right, eye, how: deep && how === 'held' ? 'deep' : how });
    }
    return events;
  }

  /** Updates each eye's open level (only from open frames, slowly) and its previous score. */
  private remember(f: Frame, leftClosed: boolean, rightClosed: boolean) {
    const a = this.cfg.baselineRate;
    for (const [e, s, closed] of [[this.eyes.left, f.left, leftClosed], [this.eyes.right, f.right, rightClosed]] as const) {
      if (!closed) e.baseline = e.baseline === null ? s : e.baseline + (s - e.baseline) * a;
      e.prev = s;
    }
  }
}
