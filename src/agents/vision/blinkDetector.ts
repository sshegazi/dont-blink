import type { Settings } from '../../core/config';

export type BlinkConfig = Settings['blink'];

/** One processed camera frame, already reduced to what the detector needs. */
export interface Frame {
  /** Timestamp in ms on a monotonic clock. */
  t: number;
  faceFound: boolean;
  /** Head turned too far for eye scores to be trusted. */
  offAxis: boolean;
  /** Eye-closure scores, 0 (open) to 1 (closed). */
  left: number;
  right: number;
}

export type DetectorEvent =
  | { type: 'FACE_DETECTED' }
  | { type: 'TRACKING_LOST'; reason: 'no_face' | 'off_axis' }
  | { type: 'EYES_OPEN'; left: number; right: number }
  | { type: 'EYES_CLOSED_CANDIDATE'; frames: number; durationMs: number }
  | { type: 'BLINK_CONFIRMED'; atMs: number; left: number; right: number };

/**
 * Turns a stream of frames into blink decisions. Pure logic: no camera, no DOM, fully testable.
 *
 * A blink is confirmed only when ALL of these hold:
 *  1. tracking is healthy (face present, facing the camera, past the settle frames)
 *  2. BOTH eyes are at or above the threshold
 *  3. for at least minFrames consecutive frames
 *  4. spanning at least minDurationMs (so frame rate does not change the rule)
 * Losing the face, even for one frame, resets the closure count. Tracking trouble is never a blink.
 */
export class BlinkDetector {
  private threshold: number;
  private tracked = false;
  private settle = 0;
  private lostSince: number | null = null;
  private closedFrames = 0;
  private closedStart = 0;
  private confirmed = false;

  constructor(private cfg: BlinkConfig) {
    this.threshold = cfg.threshold;
  }

  setThreshold(t: number) { this.threshold = t; }
  getThreshold() { return this.threshold; }
  get isTracked() { return this.tracked; }

  /** Forget all state. Call when a run is armed so nothing carries over. */
  reset() {
    this.tracked = false; this.settle = 0; this.lostSince = null;
    this.closedFrames = 0; this.closedStart = 0; this.confirmed = false;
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
    this.settle++;
    if (this.settle < this.cfg.settleFrames) return events; // first frames after (re)appearing are unreliable
    if (!this.tracked) {
      this.tracked = true;
      events.push({ type: 'FACE_DETECTED' });
    }

    const closed = f.left >= this.threshold && f.right >= this.threshold;
    if (!closed) {
      this.closedFrames = 0;
      events.push({ type: 'EYES_OPEN', left: f.left, right: f.right });
      return events;
    }

    if (this.closedFrames === 0) this.closedStart = f.t;
    this.closedFrames++;
    const durationMs = f.t - this.closedStart;
    events.push({ type: 'EYES_CLOSED_CANDIDATE', frames: this.closedFrames, durationMs });
    if (!this.confirmed && this.closedFrames >= this.cfg.minFrames && durationMs >= this.cfg.minDurationMs) {
      this.confirmed = true;
      events.push({ type: 'BLINK_CONFIRMED', atMs: f.t, left: f.left, right: f.right });
    }
    return events;
  }
}
