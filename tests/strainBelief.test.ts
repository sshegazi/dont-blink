import { describe, it, expect } from 'vitest';
import {
  PRIOR, predict, update, observationFromCount, expectedStrain, expectedSensitivity, mostLikely, MODEL_TABLES, type Belief,
} from '../src/ai/belief/strainBelief';

const sum = (b: Belief) => b[0] + b[1] + b[2];

describe('HMM belief over hidden player strain', () => {
  it('all matrices are valid probability distributions', () => {
    for (const m of [MODEL_TABLES.T_REST, MODEL_TABLES.T_PRESSURE, MODEL_TABLES.OBS]) {
      for (const row of m) expect(row.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
    }
    expect(sum(PRIOR)).toBeCloseTo(1, 10);
  });
  it('Bayes rule matches a hand calculation', () => {
    // prior [.7 .25 .05], P(TWITCH|state) = [.13 .30 .35]
    const b = update(PRIOR, 'TWITCH');
    const z = 0.7 * 0.13 + 0.25 * 0.30 + 0.05 * 0.35;
    expect(b[0]).toBeCloseTo((0.7 * 0.13) / z, 10);
    expect(b[1]).toBeCloseTo((0.25 * 0.30) / z, 10);
    expect(b[2]).toBeCloseTo((0.05 * 0.35) / z, 10);
  });
  it('prediction with no pressure applies the resting transition', () => {
    const b = predict([1, 0, 0], 0);
    expect(b[0]).toBeCloseTo(0.9, 10); expect(b[1]).toBeCloseTo(0.09, 10); expect(b[2]).toBeCloseTo(0.01, 10);
  });
  it('a strong event moves belief toward higher strain than waiting does', () => {
    const calm = predict([0.8, 0.2, 0], 0);
    const scared = predict([0.8, 0.2, 0], 0.3);
    expect(expectedStrain(scared)).toBeGreaterThan(expectedStrain(calm));
  });
  it('repeated flutters make FRAYING most likely; repeated calm makes STEADY most likely', () => {
    let up: Belief = [...PRIOR] as Belief;
    let down: Belief = [0.1, 0.3, 0.6];
    for (let i = 0; i < 6; i++) { up = update(predict(up, 0.1), 'FLUTTER'); down = update(predict(down, 0), 'CALM'); }
    expect(mostLikely(up)).toBe('FRAYING');
    expect(mostLikely(down)).toBe('STEADY');
  });
  it('stays normalised however many steps are taken', () => {
    let b: Belief = [...PRIOR] as Belief;
    for (let i = 0; i < 500; i++) b = update(predict(b, (i % 5) * 0.07), (['CALM', 'TWITCH', 'FLUTTER'] as const)[i % 3]!);
    expect(sum(b)).toBeCloseTo(1, 9);
    expect(b.every((x) => x >= 0 && Number.isFinite(x))).toBe(true);
  });
  it('maps episode counts to observations and beliefs to model inputs', () => {
    expect([0, 1, 2, 9].map(observationFromCount)).toEqual(['CALM', 'TWITCH', 'FLUTTER', 'FLUTTER']);
    expect(expectedStrain([1, 0, 0])).toBeCloseTo(0.2, 10);
    expect(expectedSensitivity([0, 0, 1])).toBeCloseTo(1.25, 10);
  });
});
