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

describe('BlinkDetector: false-positive prevention', () => {
  it('ignores a single noisy frame', () => {
    const { events } = run([...settle, [CLOSED, CLOSED], ...settle]);
    expect(blinks(events)).toBe(0);
  });
  it('ignores a closure shorter than the minimum duration', () => {
    // 2 frames at 60 fps = 16 ms between first and last closed frame
    const { events } = run([...rep<[number, number]>([OPEN, OPEN], 10), ...rep<[number, number]>([CLOSED, CLOSED], 2), ...settle], 60);
    expect(blinks(events)).toBe(0);
  });
  it('requires BOTH eyes: one closed eye (wink or tracking error) is not a blink', () => {
    const { events } = run([...settle, ...rep<[number, number]>([CLOSED, OPEN], 10)]);
    expect(blinks(events)).toBe(0);
  });
  it('ignores a partial squint below the threshold', () => {
    const { events } = run([...settle, ...rep<[number, number]>([0.4, 0.4], 20)]);
    expect(blinks(events)).toBe(0);
  });
  it('a one-frame face dropout in the middle of a closure resets it (no blink)', () => {
    const { events } = run([...settle, [CLOSED, CLOSED], [CLOSED, CLOSED], null, [CLOSED, CLOSED], [CLOSED, CLOSED]]);
    expect(blinks(events)).toBe(0);
  });
  it('ignores closed-looking frames right after the face reappears (settle frames)', () => {
    const { events } = run([...settle, ...rep(null, 20), ...rep<[number, number]>([CLOSED, CLOSED], 2)]);
    expect(blinks(events)).toBe(0);
  });
  it('does not trust eye scores while the head is turned away', () => {
    const det = new BlinkDetector(cfg);
    const events: DetectorEvent[] = [];
    for (let i = 0; i < 10; i++) events.push(...det.process({ t: i * 33, faceFound: true, offAxis: false, left: OPEN, right: OPEN }));
    for (let i = 10; i < 30; i++) events.push(...det.process({ t: i * 33, faceFound: true, offAxis: true, left: CLOSED, right: CLOSED }));
    expect(blinks(events)).toBe(0);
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

describe('BlinkDetector: configurable threshold', () => {
  it('a higher threshold needs a stronger closure', () => {
    const det = new BlinkDetector(cfg);
    det.setThreshold(0.8);
    const { events } = run([...settle, ...rep<[number, number]>([0.7, 0.7], 10)], 30, 0, det);
    expect(blinks(events)).toBe(0);
  });
});
