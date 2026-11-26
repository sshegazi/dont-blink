import { describe, it, expect } from 'vitest';
import { BlinkDetector, type DetectorEvent, type Frame } from '../src/agents/vision/blinkDetector';
import { DEFAULT_SETTINGS } from '../src/core/config';

const cfg = DEFAULT_SETTINGS.blink;
const OPEN = 0.1;
const CLOSED = 0.9;

/** Feeds frames at a given fps. Each step is [left, right] or null for "no face". */
function run(steps: ([number, number] | null)[], fps = 30, startT = 0, det = new BlinkDetector(cfg)) {
  const events: DetectorEvent[] = [];
  const dt = 1000 / fps;
  steps.forEach((s, i) => {
    const f: Frame = { t: startT + i * dt, faceFound: s !== null, offAxis: false, left: s?.[0] ?? 0, right: s?.[1] ?? 0 };
    events.push(...det.process(f));
  });
  return { events, det };
}
const rep = <T,>(v: T, n: number) => Array.from({ length: n }, () => v);
const blinks = (e: DetectorEvent[]) => e.filter((x) => x.type === 'BLINK_CONFIRMED').length;
const settle = rep<[number, number]>([OPEN, OPEN], 10); // healthy open eyes so tracking is established

describe('BlinkDetector: confirming a real blink', () => {
  it('confirms a normal blink (both eyes closed for several frames)', () => {
    const { events } = run([...settle, ...rep<[number, number]>([CLOSED, CLOSED], 6)]);
    expect(blinks(events)).toBe(1);
  });
  it('confirms at 15 fps as well (rule is time-based, not frame-count-based)', () => {
    const { events } = run([...rep<[number, number]>([OPEN, OPEN], 8), ...rep<[number, number]>([CLOSED, CLOSED], 4)], 15);
    expect(blinks(events)).toBe(1);
  });
  it('a busy laptop (11 fps): a blink that shows on ONE frame still counts; at 30 fps one such frame is not enough', () => {
    const half: [number, number] = [0.5, 0.5]; // clearly closing, but not a deep closure
    const slow = run([...rep<[number, number]>([OPEN, OPEN], 8), half, [OPEN, OPEN], [OPEN, OPEN]], 11);
    expect(blinks(slow.events)).toBe(1);
    const fast = run([...settle, half, [OPEN, OPEN], [OPEN, OPEN]], 30);
    expect(blinks(fast.events)).toBe(0);
  });
  it('reports the blink only once per run, however long the eyes stay closed', () => {
    const { events } = run([...settle, ...rep<[number, number]>([CLOSED, CLOSED], 30)]);
    expect(blinks(events)).toBe(1);
  });
  it('can confirm again after reset() (new run)', () => {
    const first = run([...settle, ...rep<[number, number]>([CLOSED, CLOSED], 6)]);
    first.det.reset();
    const second = run([...settle, ...rep<[number, number]>([CLOSED, CLOSED], 6)], 30, 10_000, first.det);
    expect(blinks(second.events)).toBe(1);
  });
});

describe('BlinkDetector: every kind of blink counts', () => {
  it('a wink counts (one eye only), left or right', () => {
    expect(blinks(run([...settle, [CLOSED, OPEN], [CLOSED, OPEN], [OPEN, OPEN]]).events)).toBe(1);
    expect(blinks(run([...settle, [OPEN, CLOSED], [OPEN, CLOSED], [OPEN, OPEN]]).events)).toBe(1);
  });
  it('says which eye and which rule caught it', () => {
    const e = run([...settle, [OPEN, 0.95], [OPEN, OPEN]]).events.find((x) => x.type === 'BLINK_CONFIRMED');
    expect(e).toMatchObject({ eye: 'right', how: 'deep' });
  });
  it('an unmistakable closure counts on a single frame (a very fast blink at a low frame rate)', () => {
    expect(blinks(run([...settle, [CLOSED, CLOSED], [OPEN, OPEN]], 15).events)).toBe(1);
  });
  it('a fast blink the model only reports as a partial spike still counts (quick jump above the open level)', () => {
    // never reaches the 0.42 threshold: 0.1 -> 0.4 -> 0.38 -> 0.1 in 100 ms
    expect(blinks(run([...settle, [0.4, 0.38], [0.38, 0.4], [OPEN, OPEN]]).events)).toBe(1);
  });
  it('the eyelid gap alone catches a blink the score misses', () => {
    const det = new BlinkDetector(cfg);
    det.calibrate({ thresholdLeft: 0.42, thresholdRight: 0.42, earLeft: 0.3, earRight: 0.3, baselineLeft: OPEN, baselineRight: OPEN });
    const events: DetectorEvent[] = [];
    const frames: [number, number][] = [...rep<[number, number]>([0.3, 0.3], 10), [0.1, 0.12], [0.11, 0.1], [0.3, 0.3]];
    frames.forEach(([el, er], i) => events.push(...det.process({ t: i * 33, faceFound: true, offAxis: false, left: OPEN, right: OPEN, earLeft: el, earRight: er })));
    expect(events.find((x) => x.type === 'BLINK_CONFIRMED')).toMatchObject({ how: 'lid', eye: 'both' });
  });
  it('with winks switched off, one eye is not enough', () => {
    const det = new BlinkDetector({ ...cfg, winks: false });
    expect(blinks(run([...settle, [CLOSED, OPEN], [CLOSED, OPEN], [OPEN, OPEN]], 30, 0, det).events)).toBe(0);
  });
});

describe('BlinkDetector: false-positive prevention', () => {
  it('ignores a single slightly-closed noisy frame', () => {
    // just over the threshold for one frame, not a jump from the open level, not unmistakable
    const steps: [number, number][] = rep([0.3, 0.3], 10);
    expect(blinks(run([...steps, [0.45, 0.3], [0.3, 0.3]]).events)).toBe(0);
  });
  it('ignores a partial squint below the threshold that does not come on fast', () => {
    const slow: [number, number][] = [0.15, 0.2, 0.25, 0.3, 0.33, 0.36, 0.38, 0.38, 0.38].map((v) => [v, v]);
    expect(blinks(run([...settle, ...slow]).events)).toBe(0);
  });
  it('a slow drift (looking down, getting tired) is followed, not counted', () => {
    const drift: [number, number][] = Array.from({ length: 60 }, (_, i) => [0.1 + i * 0.005, 0.1 + i * 0.005]);
    expect(blinks(run([...settle, ...drift]).events)).toBe(0);
  });
  it('a one-frame face dropout in the middle of a slight closure resets it (no blink)', () => {
    expect(blinks(run([...settle, [0.45, 0.3], null, [0.45, 0.3], [OPEN, OPEN]]).events)).toBe(0);
  });
  it('a closed-looking frame while the face is lost or turned is never a blink', () => {
    const det = new BlinkDetector(cfg);
    const ev: DetectorEvent[] = [];
    for (let i = 0; i < 10; i++) ev.push(...det.process({ t: i * 33, faceFound: true, offAxis: false, left: OPEN, right: OPEN }));
    for (let i = 10; i < 20; i++) ev.push(...det.process({ t: i * 33, faceFound: true, offAxis: true, left: 0.99, right: 0.99 }));
    expect(blinks(ev)).toBe(0);
  });
});

describe('BlinkDetector: tracking loss is never a blink', () => {
  it('a missing face for less than the grace period emits nothing', () => {
    const { events } = run([...settle, ...rep(null, 5), ...settle]); // 5 frames at 30 fps = 167 ms
    expect(events.some((e) => e.type === 'TRACKING_LOST')).toBe(false);
    expect(blinks(events)).toBe(0);
  });
  it('a missing face beyond the grace period emits TRACKING_LOST once, and no blink', () => {
    const { events } = run([...settle, ...rep(null, 40)]);
    expect(events.filter((e) => e.type === 'TRACKING_LOST')).toHaveLength(1);
    expect(blinks(events)).toBe(0);
  });
  it('emits FACE_DETECTED again when the face comes back', () => {
    const { events } = run([...settle, ...rep(null, 40), ...settle]);
    expect(events.filter((e) => e.type === 'FACE_DETECTED')).toHaveLength(2);
  });
  it('reports off_axis as the reason when the face is present but turned', () => {
    const det = new BlinkDetector(cfg);
    const events: DetectorEvent[] = [];
    for (let i = 0; i < 10; i++) events.push(...det.process({ t: i * 33, faceFound: true, offAxis: false, left: OPEN, right: OPEN }));
    for (let i = 10; i < 40; i++) events.push(...det.process({ t: i * 33, faceFound: true, offAxis: true, left: OPEN, right: OPEN }));
    expect(events.find((e) => e.type === 'TRACKING_LOST')).toMatchObject({ reason: 'off_axis' });
  });
});

describe('BlinkDetector: per-eye calibration', () => {
  it('each eye uses its own threshold', () => {
    const det = new BlinkDetector(cfg);
    det.calibrate({ thresholdLeft: 0.6, thresholdRight: 0.42, earLeft: null, earRight: null, baselineLeft: 0.35, baselineRight: OPEN });
    // left eye reads high when open (0.35): 0.5 on the left is not a blink for it, 0.5 on the right is
    expect(blinks(run([...rep<[number, number]>([0.35, OPEN], 10), [0.5, OPEN], [0.5, OPEN], [0.35, OPEN]], 30, 0, det).events)).toBe(0);
    const det2 = new BlinkDetector(cfg);
    det2.calibrate({ thresholdLeft: 0.6, thresholdRight: 0.42, earLeft: null, earRight: null, baselineLeft: 0.35, baselineRight: OPEN });
    expect(blinks(run([...rep<[number, number]>([0.35, OPEN], 10), [0.35, 0.5], [0.35, 0.5], [0.35, OPEN]], 30, 0, det2).events)).toBe(1);
  });
});
