import { describe, it, expect } from 'vitest';
import { Calibrator } from '../src/agents/vision/calibrator';
import { DEFAULT_SETTINGS } from '../src/core/config';

const cfg = DEFAULT_SETTINGS.blink;

/** Feeds `ms` of good open-eye frames at 30 fps starting at t0. */
function feed(c: Calibrator, ms: number, l = 0.1, r = 0.1, t0 = 0) {
  let s = c.add(t0, true, l, r);
  for (let t = t0 + 33; t <= t0 + ms; t += 33) s = c.add(t, true, l, r);
  return s;
}

describe('Calibrator', () => {
  it('finishes after enough continuous open-eye frames and sets a sane threshold', () => {
    const c = new Calibrator(cfg);
    const s = feed(c, 2600);
    expect(s.state).toBe('done');
    const r = c.getResult()!;
    expect(r.threshold).toBeGreaterThanOrEqual(cfg.threshold);
    expect(r.threshold).toBeLessThanOrEqual(cfg.maxThreshold);
    expect(r.baselineLeft).toBeCloseTo(0.1);
  });
  it('raises the threshold for a face whose open eyes read higher, but never above the cap', () => {
    const c = new Calibrator(cfg);
    feed(c, 2600, 0.4, 0.4);
    const r = c.getResult()!;
    expect(r.threshold).toBeCloseTo(0.65, 2); // 0.4 + 0.25 margin
    const c2 = new Calibrator({ ...cfg, openCeiling: 1 });
    feed(c2, 2600, 0.8, 0.8);
    expect(c2.getResult()!.threshold).toBe(cfg.maxThreshold);
  });
  it('restarts when the participant blinks during calibration', () => {
    const c = new Calibrator(cfg);
    feed(c, 2000);
    const s = c.add(2100, true, 0.9, 0.9);
    expect(s).toMatchObject({ state: 'collecting', progress: 0 });
    expect(c.getResult()).toBeNull();
  });
  it('restarts when the face is lost and explains why', () => {
    const c = new Calibrator(cfg);
    feed(c, 1500);
    const s = c.add(1600, false, 0, 0, 'Move closer to the camera.');
    expect(s).toMatchObject({ state: 'collecting', progress: 0, hint: 'Move closer to the camera.' });
  });
  it('does not finish on too few samples (very low frame rate)', () => {
    const c = new Calibrator(cfg);
    let s = c.add(0, true, 0.1, 0.1);
    for (let t = 500; t <= 3000; t += 500) s = c.add(t, true, 0.1, 0.1);
    expect(s.state).toBe('collecting');
  });
});
