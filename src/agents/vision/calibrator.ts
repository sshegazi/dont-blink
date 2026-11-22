import type { BlinkConfig } from './blinkDetector';

export interface CalibrationResult {
  baselineLeft: number;
  baselineRight: number;
  /** 95th percentile of the averaged open-eye score: the "noisiest" normal reading. */
  p95: number;
  /** The blink threshold to use for this person and lighting (the lower of the two eyes). */
  threshold: number;
  /** Per eye: each eye gets its own threshold (eyes often read differently). */
  thresholdLeft: number;
  thresholdRight: number;
  /** Median open eyelid gap (aspect ratio) per eye; null when the camera path gave none. */
  earLeft: number | null;
  earRight: number | null;
  samples: number;
}

export interface CalibrationStatus {
  state: 'idle' | 'collecting' | 'done';
  progress: number;
  hint: string;
}

/**
 * Learns what "eyes open" looks like for this face in this light.
 * Needs continuous good frames with eyes clearly open; any problem restarts the capture.
 */
export class Calibrator {
  private samples: { l: number; r: number; el?: number; er?: number }[] = [];
  private startT: number | null = null;
  private result: CalibrationResult | null = null;
  private hint = '';

  constructor(private cfg: BlinkConfig) {}

  reset() { this.samples = []; this.startT = null; this.result = null; this.hint = ''; }
  getResult() { return this.result; }

  /** `usable` = face present, facing camera, good distance. `problem` explains why not. */
  add(t: number, usable: boolean, left: number, right: number, problem = '', earLeft?: number, earRight?: number): CalibrationStatus {
    if (this.result) return { state: 'done', progress: 1, hint: '' };

    if (!usable) return this.restart(problem || 'Position your face in the frame.');
    if (left > this.cfg.openCeiling || right > this.cfg.openCeiling) {
      return this.restart('Keep your eyes wide open. Restarting.');
    }

    this.samples.push({ l: left, r: right, el: earLeft, er: earRight });
    this.startT ??= t;
    const progress = Math.min(1, (t - this.startT) / this.cfg.calibrationMs);
    if (progress >= 1 && this.samples.length >= this.cfg.calibrationMinSamples) {
      this.result = this.compute();
      return { state: 'done', progress: 1, hint: '' };
    }
    this.hint = progress >= 1 ? 'Low frame rate, still measuring...' : 'Hold still, eyes open.';
    return { state: 'collecting', progress, hint: this.hint };
  }

  private restart(hint: string): CalibrationStatus {
    this.samples = []; this.startT = null; this.hint = hint;
    return { state: 'collecting', progress: 0, hint };
  }

  private compute(): CalibrationResult {
    const n = this.samples.length;
    const mean = (pick: (s: { l: number; r: number }) => number) =>
      this.samples.reduce((a, s) => a + pick(s), 0) / n;
    const pct = (vals: number[], q: number) => { const v = [...vals].sort((a, b) => a - b); return v[Math.floor(q * (v.length - 1))] ?? 0; };
    const p95 = pct(this.samples.map((s) => (s.l + s.r) / 2), 0.95);
    const thr = (p: number) => Math.min(this.cfg.maxThreshold, Math.max(this.cfg.threshold, p + this.cfg.thresholdMargin));
    const thresholdLeft = thr(pct(this.samples.map((s) => s.l), 0.95));
    const thresholdRight = thr(pct(this.samples.map((s) => s.r), 0.95));
    const ear = (pick: (s: { el?: number; er?: number }) => number | undefined) => {
      const v = this.samples.map(pick).filter((x): x is number => typeof x === 'number' && x > 0);
      return v.length >= this.samples.length / 2 ? pct(v, 0.5) : null;
    };
    return {
      baselineLeft: mean((s) => s.l), baselineRight: mean((s) => s.r), p95,
      threshold: Math.min(thresholdLeft, thresholdRight), thresholdLeft, thresholdRight,
      earLeft: ear((s) => s.el), earRight: ear((s) => s.er), samples: n,
    };
  }
}
