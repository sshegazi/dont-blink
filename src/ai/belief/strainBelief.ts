/**
 * Hidden Markov Model over the player's hidden "strain" state (uncertainty and probabilistic
 * reasoning). We never see strain directly, only noisy observations: how many near-blink episodes
 * the Vision Agent reported during the last round.
 *
 *   hidden state  : STEADY | STRAINED | FRAYING
 *   observation   : CALM (0 episodes) | TWITCH (1) | FLUTTER (2 or more) in one 4 s round
 *   each round    : PREDICT (belief x transition, which depends on the event just played)
 *                   then UPDATE (belief x observation likelihood, normalised)   = forward algorithm
 *
 * ALL NUMBERS BELOW ARE DESIGN ASSUMPTIONS, not measured values. They are plausible and easy to
 * change; the algorithm, not the numbers, is what this module demonstrates.
 */
export const STRAIN_STATES = ['STEADY', 'STRAINED', 'FRAYING'] as const;
export type StrainState = (typeof STRAIN_STATES)[number];
export const OBSERVATIONS = ['CALM', 'TWITCH', 'FLUTTER'] as const;
export type Observation = (typeof OBSERVATIONS)[number];

export type Belief = [number, number, number];

/** An open-eye reading at or above this fraction of the blink threshold counts as near-blink. */
export const NEAR_BLINK_FRACTION = 0.6;

/** P(next | current) when nothing frightening happened (rows: current state). */
const T_REST: number[][] = [
  [0.90, 0.09, 0.01],
  [0.15, 0.70, 0.15],
  [0.02, 0.18, 0.80],
];
/** P(next | current) under full pressure (a very strong event). Blended in by the event's strain. */
const T_PRESSURE: number[][] = [
  [0.60, 0.35, 0.05],
  [0.05, 0.60, 0.35],
  [0.00, 0.10, 0.90],
];
/** P(observation | state), rows are states, columns CALM/TWITCH/FLUTTER. */
const OBS: number[][] = [
  [0.85, 0.13, 0.02],
  [0.55, 0.30, 0.15],
  [0.25, 0.35, 0.40],
];
export const PRIOR: Belief = [0.70, 0.25, 0.05];

/** What each hidden state means for the search model (see directorModel.ts). */
export const STATE_STRAIN: readonly number[] = [0.20, 0.50, 0.80];
export const STATE_SENSITIVITY: readonly number[] = [0.85, 1.0, 1.25];

/** Pressure at which an event counts as a "full" pressure transition. Events at about 0.30 (close contact). */
const FULL_PRESSURE = 0.30;

export function normalize(b: number[]): Belief {
  const s = b[0]! + b[1]! + b[2]!;
  if (s <= 0) return [...PRIOR] as Belief;
  return [b[0]! / s, b[1]! / s, b[2]! / s];
}

export function observationFromCount(episodes: number): Observation {
  return episodes <= 0 ? 'CALM' : episodes === 1 ? 'TWITCH' : 'FLUTTER';
}

/** Prediction step. `pressure` is the baseStrain of the event played (0 for waiting). */
export function predict(b: Belief, pressure: number): Belief {
  const w = Math.max(0, Math.min(1, pressure / FULL_PRESSURE));
  const out = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) out[j]! += b[i]! * ((1 - w) * T_REST[i]![j]! + w * T_PRESSURE[i]![j]!);
  }
  return normalize(out);
}

/** Update step: Bayes rule with the observation likelihood. */
export function update(b: Belief, obs: Observation): Belief {
  const o = OBSERVATIONS.indexOf(obs);
  return normalize([b[0]! * OBS[0]![o]!, b[1]! * OBS[1]![o]!, b[2]! * OBS[2]![o]!]);
}

export const expectedStrain = (b: Belief): number => b[0] * STATE_STRAIN[0]! + b[1] * STATE_STRAIN[1]! + b[2] * STATE_STRAIN[2]!;
export const expectedSensitivity = (b: Belief): number => b[0] * STATE_SENSITIVITY[0]! + b[1] * STATE_SENSITIVITY[1]! + b[2] * STATE_SENSITIVITY[2]!;
export const mostLikely = (b: Belief): StrainState => STRAIN_STATES[b.indexOf(Math.max(...b))]!;

/** The model's matrices, for the Control Center and the docs. */
export const MODEL_TABLES = { T_REST, T_PRESSURE, OBS, PRIOR, STATE_STRAIN, STATE_SENSITIVITY };
