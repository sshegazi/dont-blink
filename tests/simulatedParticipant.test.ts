import { describe, it, expect } from 'vitest';
import { BlinkDetector, type DetectorEvent } from '../src/agents/vision/blinkDetector';
import {
  SIM_PROFILES, SIM_PROFILE_IDS, SimulatedParticipant, isSimProfileId, type SimFrame, type SimOptions, type SimProfile,
} from '../src/agents/vision/simulatedParticipant';
import { factorySettings } from '../src/core/config';
import { seededRng } from '../src/core/random';

const cfg = () => factorySettings().blink;
/** A participant that does exactly one kind of thing, so each rule can be checked on its own. */
const only = (what: Partial<SimProfile>): Partial<SimProfile> => ({ baseRate: 0, strainRate: 0, scareGain: 0, twitchRate: 0, lookAwayPerMin: 0, ...what });
const make = (seed: number, o: SimOptions = {}, c = cfg()) => new SimulatedParticipant(c, seededRng(seed), o);

/** Feeds a participant to the real blink detector at a given frame spacing. */
function drive(p: SimulatedParticipant, c = cfg(), frameMs = 33, totalMs = 60_000, onFrame?: (f: SimFrame, t: number) => void) {
  const det = new BlinkDetector(c);
  const events: { t: number; e: DetectorEvent }[] = [];
  for (let t = 0; t <= totalMs; t += frameMs) {
    const f = p.frame(t);
    onFrame?.(f, t);
    for (const e of det.process({ t, faceFound: f.faceFound, offAxis: f.offAxis, left: f.left, right: f.right })) events.push({ t, e });
  }
  return { events, det };
}
const count = (ev: { e: DetectorEvent }[], type: DetectorEvent['type']) => ev.filter((x) => x.e.type === type).length;

describe('SimulatedParticipant: before the run', () => {
  it('holds still with both eyes clearly open and the face in a good position', () => {
    const p = make(1, { profile: 'nervous' });
    for (let t = 0; t < 30_000; t += 33) {
      const f = p.frame(t);
      expect(f).toMatchObject({ faceFound: true, offAxis: false, action: 'watching' });
      expect(f.left).toBeLessThan(cfg().openCeiling);
      expect(f.right).toBeLessThan(cfg().openCeiling);
      expect(f.faceWidth).toBeGreaterThanOrEqual(cfg().minFaceWidth);
      expect(f.faceWidth).toBeLessThanOrEqual(cfg().maxFaceWidth);
    }
    expect(p.stats).toEqual({ blinks: 0, twitches: 0, lookAways: 0 });
  });
  it('has no blink chance until begin() is called, and none again after end()', () => {
    const p = make(2);
    expect(p.hazard(10_000)).toBe(0);
    p.begin(0);
    expect(p.hazard(10_000)).toBeGreaterThan(0);
    p.end();
    expect(p.hazard(10_000)).toBe(0);
  });
  it('scares before the run starts do not carry into it', () => {
    const p = make(3);
    p.scare(5);
    p.begin(0);
    expect(p.hazard(0)).toBeCloseTo(p.profile.baseRate, 10);
  });
});

describe('SimulatedParticipant: repeatable and plausible', () => {
  const trace = (seed: number) => {
    const p = make(seed, { profile: 'average' });
    p.begin(0);
    const out: string[] = [];
    for (let t = 0; t < 40_000; t += 33) { const f = p.frame(t); out.push(`${f.action}:${f.left.toFixed(3)}`); }
    return out.join('|');
  };
  it('the same seed gives the same behaviour, a different seed does not', () => {
    expect(trace(11)).toBe(trace(11));
    expect(trace(11)).not.toBe(trace(12));
  });
  it('the chance of a blink grows the longer it stares', () => {
    const p = make(4, { profile: 'average' });
    p.begin(0);
    expect(p.hazard(60_000)).toBeGreaterThan(p.hazard(10_000));
    expect(p.hazard(10_000)).toBeGreaterThan(p.hazard(0));
  });
  it('a scare raises the chance, and it fades', () => {
    const p = make(5, { profile: 'average' });
    p.begin(0);
    p.frame(0);
    const calm = p.hazard(0);
    p.scare(1);
    const scared = p.hazard(0);
    expect(scared).toBeGreaterThan(calm);
    for (let t = 33; t <= 20_000; t += 33) p.frame(t);
    expect(p.hazard(0)).toBeCloseTo(calm, 3);
  });
  it('a bigger scare raises it more', () => {
    const a = make(6); const b = make(6);
    a.begin(0); b.begin(0);
    a.scare(0.5); b.scare(2);
    expect(b.hazard(0)).toBeGreaterThan(a.hazard(0));
  });
  it('every profile has a name and isSimProfileId only accepts real ones', () => {
    for (const id of SIM_PROFILE_IDS) { expect(isSimProfileId(id)).toBe(true); expect(SIM_PROFILES[id].label.length).toBeGreaterThan(0); }
    expect(isSimProfileId('toString')).toBe(false);
    expect(isSimProfileId('')).toBe(false);
    expect(isSimProfileId(3)).toBe(false);
  });
  it('steady lasts longer than average, which lasts longer than nervous (scares every 6 s, 150 seeds each)', () => {
    const median = (id: 'steady' | 'average' | 'nervous') => {
      const times: number[] = [];
      for (let seed = 1; seed <= 150; seed++) {
        const p = make(seed, { profile: id });
        p.begin(0);
        let t = 0; let nextScare = 3000;
        for (; t < 600_000; t += 33) {
          if (t >= nextScare) { p.scare(1); nextScare += 6000; }
          if (p.frame(t).action === 'blinking') break;
        }
        times.push(t / 1000);
      }
      return times.sort((x, y) => x - y)[75]!;
    };
    const [s, a, n] = [median('steady'), median('average'), median('nervous')];
    expect(s).toBeGreaterThan(a);
    expect(a).toBeGreaterThan(n);
    expect(s).toBeGreaterThan(40); expect(s).toBeLessThan(120);
    expect(a).toBeGreaterThan(18); expect(a).toBeLessThan(60);
    expect(n).toBeGreaterThan(8); expect(n).toBeLessThan(35);
  });
});

describe('SimulatedParticipant on a slow machine', () => {
  const survival = (frameMs: number, seed: number) => {
    const p = make(seed, { profile: 'average' });
    p.begin(0);
    for (let t = 0; t < 900_000; t += frameMs) if (p.frame(t).action === 'blinking') return t / 1000;
    return 900;
  };
  it('lasts about as long at 1 frame a second as at 30: the participant follows real time, not the frame count', () => {
    const median = (frameMs: number) => {
      const xs = Array.from({ length: 120 }, (_, i) => survival(frameMs, i + 1)).sort((a, b) => a - b);
      return xs[60]!;
    };
    const fast = median(33); const slow = median(1000);
    expect(slow).toBeGreaterThan(fast * 0.6);
    expect(slow).toBeLessThan(fast * 1.6);
  });
  it('a long pause (a suspended tab) does not make a blink certain', () => {
    let blinked = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const p = make(seed, { profile: 'steady' });
      p.begin(0); p.frame(0);
      if (p.frame(600_000).action === 'blinking') blinked++; // ten minutes of silence, then one frame
    }
    expect(blinked).toBeLessThan(10);
  });
});

describe('SimulatedParticipant meets the real blink rule', () => {
  for (const frameMs of [16, 33, 66, 100, 250]) {
    it(`every deliberate blink is confirmed by the detector at ${Math.round(1000 / frameMs)} frames per second`, () => {
      for (let seed = 1; seed <= 12; seed++) {
        const p = make(seed, { override: only({ baseRate: 0.5 }) });
        p.begin(0);
        const det = new BlinkDetector(cfg());
        let started = 0; let confirmed = 0; let open = true; let needReset = false;
        for (let t = 0; t <= 120_000; t += frameMs) {
          const f = p.frame(t);
          if (f.action === 'blinking' && open) { started++; open = false; }
          if (f.action !== 'blinking') { open = true; if (needReset) { det.reset(); needReset = false; } } // a detector only reports one blink until it is re-armed
          for (const e of det.process({ t, faceFound: f.faceFound, offAxis: f.offAxis, left: f.left, right: f.right })) {
            if (e.type === 'BLINK_CONFIRMED') { confirmed++; needReset = true; }
          }
        }
        expect(started).toBeGreaterThan(10);
        // a blink right at the end of the loop may be cut off; every other one must be confirmed
        expect(confirmed).toBeGreaterThanOrEqual(started - 1);
        expect(confirmed).toBeLessThanOrEqual(started);
      }
    });
  }
  it('a twitch is never a blink, at any frame rate and with a stricter rule too', () => {
    for (const [frameMs, minFrames] of [[16, 2], [33, 2], [100, 2], [33, 3], [33, 5]] as const) {
      const c = { ...cfg(), minFrames };
      const p = make(21, { override: only({ twitchRate: 3 }) }, c);
      p.begin(0);
      const { events } = drive(p, c, frameMs, 300_000);
      expect(p.stats.twitches).toBeGreaterThan(100);
      expect(count(events, 'BLINK_CONFIRMED')).toBe(0);
      expect(count(events, 'EYES_CLOSED_CANDIDATE')).toBeGreaterThan(0);
    }
  });
  it('with a one-frame rule there is no such thing as a sub-blink, so the participant does not twitch', () => {
    const c = { ...cfg(), minFrames: 1 };
    const p = make(22, { override: only({ twitchRate: 3 }) }, c);
    p.begin(0);
    drive(p, c, 33, 60_000);
    expect(p.stats.twitches).toBe(0);
  });
  it('looking away is tracking loss and never a blink', () => {
    const p = make(31, { override: only({ lookAwayPerMin: 30 }), awayBudgetMs: 60_000 });
    p.begin(0);
    const { events } = drive(p, cfg(), 33, 240_000);
    expect(p.stats.lookAways).toBeGreaterThan(10);
    expect(count(events, 'TRACKING_LOST')).toBe(p.stats.lookAways);
    expect(count(events, 'BLINK_CONFIRMED')).toBe(0);
    expect(count(events, 'FACE_DETECTED')).toBeGreaterThanOrEqual(p.stats.lookAways); // it comes back each time
  });
  it('caps the total time spent looking away, so a demo is not voided by the loss budget', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const p = make(seed, { override: only({ lookAwayPerMin: 60 }) });
      p.begin(0);
      let awayMs = 0;
      drive(p, cfg(), 33, 600_000, (f) => { if (f.action === 'away') awayMs += 33; });
      expect(awayMs).toBeLessThanOrEqual(cfg().lossBudgetMs * 0.6 + 1600 + 100);
      expect(awayMs).toBeLessThan(cfg().lossBudgetMs);
    }
  });
  it('the calibrator-visible open score stays below the open ceiling for any seed', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const p = make(seed);
      for (let t = 0; t < 3000; t += 33) expect(Math.max(p.frame(t).left, p.frame(t).right)).toBeLessThan(cfg().openCeiling);
    }
  });
  it('closed eyes always clear the highest threshold the calibrator can choose', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const p = make(seed, { override: only({ baseRate: 1 }) });
      p.begin(0);
      for (let t = 0; t < 20_000; t += 33) {
        const f = p.frame(t);
        if (f.action === 'blinking') { expect(f.left).toBeGreaterThanOrEqual(cfg().maxThreshold); expect(f.right).toBeGreaterThanOrEqual(cfg().maxThreshold); }
      }
    }
  });
});
