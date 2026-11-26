import { HARD_MAX_FLASHES_PER_SECOND, type Settings } from '../core/config';

export type Applies = 'now' | 'next calibration' | 'next run';

export interface FieldSpec {
  /** Stable id, also the key in the saved settings. */
  id: string;
  group: string;
  label: string;
  help: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  integer?: boolean;
  /** When the value starts to matter, shown next to the field. */
  applies: Applies;
  get(s: Settings): number;
  set(s: Settings, v: number): void;
}

const tier = (i: number) => ({
  get: (s: Settings) => s.difficulty.tiers[i]!.fromMs,
  set: (s: Settings, v: number) => { s.difficulty.tiers[i]!.fromMs = v; },
});

/**
 * Every setting Admin Mode may change, with the range it is allowed to take. Anything not listed
 * here cannot be changed from the screen or from a saved file. The ranges are the safe envelope:
 * the flash rate cannot go above 3 per second, the volume has its own cap, and so on.
 */
export const FIELDS: readonly FieldSpec[] = [
  // ---- blink detection --------------------------------------------------------------
  { id: 'blink.threshold', group: 'Blink detection', label: 'Eye-closed score', help: 'Score (0 open, 1 shut) at which an eye counts as closed. Calibration can raise it for a visitor, never lower it.', unit: '', min: 0.3, max: 0.8, step: 0.01, applies: 'next calibration', get: (s) => s.blink.threshold, set: (s, v) => { s.blink.threshold = v; } },
  { id: 'blink.minFrames', group: 'Blink detection', label: 'Frames closed', help: 'An eye must look closed for this many frames in a row to count, unless the closure is unmistakable (then one frame is enough).', unit: 'frames', min: 1, max: 6, step: 1, integer: true, applies: 'next run', get: (s) => s.blink.minFrames, set: (s, v) => { s.blink.minFrames = v; } },
  { id: 'blink.minDurationMs', group: 'Blink detection', label: 'Time closed', help: 'and for at least this long, so a faster or slower camera does not change the rule.', unit: 'ms', min: 0, max: 300, step: 5, integer: true, applies: 'next run', get: (s) => s.blink.minDurationMs, set: (s, v) => { s.blink.minDurationMs = v; } },
  { id: 'blink.jump', group: 'Blink detection', label: 'Fast-blink jump', help: 'A quick rise this far above the eye’s own open level counts as a blink, even if it never reaches the closed score (fast blinks look like short spikes to the camera).', unit: '', min: 0.12, max: 0.5, step: 0.01, applies: 'next run', get: (s) => s.blink.jump, set: (s, v) => { s.blink.jump = v; } },
  { id: 'blink.earClosed', group: 'Blink detection', label: 'Eyelid gap closed', help: 'The lids count as closed below this share of the visitor’s calibrated open gap.', unit: '', min: 0.3, max: 0.85, step: 0.01, applies: 'next run', get: (s) => s.blink.earClosed, set: (s, v) => { s.blink.earClosed = v; } },
  { id: 'pacing.scareDueMs', group: 'Pacing', label: 'A jumpscare at least every', help: 'Exhibition pacing: past the calm opening, if no jumpscare happened for this long, the Director must pick a scare (or bring the Watcher closer) instead of a teaser.', unit: 'ms', min: 6000, max: 60000, step: 1000, integer: true, applies: 'next run', get: (s) => s.pacing.scareDueMs, set: (s, v) => { s.pacing.scareDueMs = v; } },
  { id: 'pacing.overtimeMs', group: 'Pacing', label: 'Overtime starts at', help: 'For visitors who will not blink: from this survival time the lights surge, the Watcher can come back, and scares come faster.', unit: 'ms', min: 30000, max: 300000, step: 5000, integer: true, applies: 'next run', get: (s) => s.pacing.overtimeMs, set: (s, v) => { s.pacing.overtimeMs = v; } },
  { id: 'pacing.overtimeScareDueMs', group: 'Pacing', label: 'In overtime, a jumpscare at least every', help: 'Like the jumpscare interval above, but in overtime.', unit: 'ms', min: 4000, max: 30000, step: 1000, integer: true, applies: 'next run', get: (s) => s.pacing.overtimeScareDueMs, set: (s, v) => { s.pacing.overtimeScareDueMs = v; } },
  { id: 'blink.settleFrames', group: 'Blink detection', label: 'Frames ignored after a face appears', help: 'The first frames after a face (re)appears are unreliable.', unit: 'frames', min: 0, max: 10, step: 1, integer: true, applies: 'next run', get: (s) => s.blink.settleFrames, set: (s, v) => { s.blink.settleFrames = v; } },
  { id: 'blink.thresholdMargin', group: 'Calibration', label: 'Calibration margin', help: 'Calibrated threshold = the visitor’s own open-eye level plus this margin.', unit: '', min: 0.05, max: 0.4, step: 0.01, applies: 'next calibration', get: (s) => s.blink.thresholdMargin, set: (s, v) => { s.blink.thresholdMargin = v; } },
  { id: 'blink.maxThreshold', group: 'Calibration', label: 'Highest calibrated threshold', help: 'Cap on the calibrated threshold (people with heavy-lidded eyes would otherwise never blink).', unit: '', min: 0.45, max: 0.95, step: 0.01, applies: 'next calibration', get: (s) => s.blink.maxThreshold, set: (s, v) => { s.blink.maxThreshold = v; } },
  { id: 'blink.openCeiling', group: 'Calibration', label: 'Open-eye ceiling', help: 'During calibration, a score above this means the eyes were not open: it starts again.', unit: '', min: 0.2, max: 0.6, step: 0.01, applies: 'next calibration', get: (s) => s.blink.openCeiling, set: (s, v) => { s.blink.openCeiling = v; } },
  // ---- tracking ----------------------------------------------------------------------
  { id: 'blink.trackingGraceMs', group: 'Tracking', label: 'Face-missing grace', help: 'A face missing for less than this is a glitch, not a tracking loss.', unit: 'ms', min: 100, max: 1500, step: 50, integer: true, applies: 'next run', get: (s) => s.blink.trackingGraceMs, set: (s, v) => { s.blink.trackingGraceMs = v; } },
  { id: 'blink.lossBudgetMs', group: 'Tracking', label: 'Tracking-loss budget', help: 'Total time tracking may be lost in one run before the run is voided (no score).', unit: 'ms', min: 1000, max: 20000, step: 500, integer: true, applies: 'next run', get: (s) => s.blink.lossBudgetMs, set: (s, v) => { s.blink.lossBudgetMs = v; } },
  { id: 'blink.maxOffAxisYaw', group: 'Tracking', label: 'Head-turn limit', help: 'Head turn (0 straight, 0.5 very turned) beyond which eye readings are not trusted.', unit: '', min: 0.1, max: 0.5, step: 0.01, applies: 'next run', get: (s) => s.blink.maxOffAxisYaw, set: (s, v) => { s.blink.maxOffAxisYaw = v; } },
  { id: 'blink.minFaceWidth', group: 'Tracking', label: 'Smallest face', help: 'Face width as a share of the picture. Smaller than this: "come closer".', unit: '', min: 0.1, max: 0.4, step: 0.01, applies: 'next run', get: (s) => s.blink.minFaceWidth, set: (s, v) => { s.blink.minFaceWidth = v; } },
  { id: 'blink.maxFaceWidth', group: 'Tracking', label: 'Largest face', help: 'Larger than this: "move back".', unit: '', min: 0.4, max: 0.9, step: 0.01, applies: 'next run', get: (s) => s.blink.maxFaceWidth, set: (s, v) => { s.blink.maxFaceWidth = v; } },
  // ---- sound and effects ---------------------------------------------------------------
  { id: 'audio.masterVolume', group: 'Sound and effects', label: 'Volume', help: 'Master volume (the visitors’ slider moves it too).', unit: '', min: 0, max: 1, step: 0.05, applies: 'now', get: (s) => s.audio.masterVolume, set: (s, v) => { s.audio.masterVolume = v; } },
  { id: 'audio.maxVolume', group: 'Sound and effects', label: 'Volume ceiling', help: 'The slider cannot go above this. Lower it for a quiet room.', unit: '', min: 0.2, max: 1, step: 0.05, applies: 'now', get: (s) => s.audio.maxVolume, set: (s, v) => { s.audio.maxVolume = v; } },
  { id: 'horror.intensityScale', group: 'Sound and effects', label: 'Effect loudness', help: 'Multiplies the loudness of every horror sound.', unit: '×', min: 0, max: 1.2, step: 0.05, applies: 'now', get: (s) => s.horror.intensityScale, set: (s, v) => { s.horror.intensityScale = v; } },
  { id: 'horror.maxFlashesPerSecond', group: 'Sound and effects', label: 'Flashes per second', help: `Photosensitivity guard. It can be lowered, never raised above ${HARD_MAX_FLASHES_PER_SECOND}; 0 turns flashes off.`, unit: '/ s', min: 0, max: HARD_MAX_FLASHES_PER_SECOND, step: 1, integer: true, applies: 'now', get: (s) => s.horror.maxFlashesPerSecond, set: (s, v) => { s.horror.maxFlashesPerSecond = v; } },
  // ---- difficulty ----------------------------------------------------------------------
  { id: 'difficulty.UNEASY', group: 'Difficulty (survival time at which each level starts)', label: 'UNEASY from', help: 'The first level, CALM, always starts at 0.', unit: 'ms', min: 5000, max: 120000, step: 1000, integer: true, applies: 'next run', ...tier(1) },
  { id: 'difficulty.DANGER', group: 'Difficulty (survival time at which each level starts)', label: 'DANGER from', help: 'Must be later than UNEASY.', unit: 'ms', min: 10000, max: 240000, step: 1000, integer: true, applies: 'next run', ...tier(2) },
  { id: 'difficulty.CRITICAL', group: 'Difficulty (survival time at which each level starts)', label: 'CRITICAL from', help: 'Must be later than DANGER.', unit: 'ms', min: 20000, max: 480000, step: 1000, integer: true, applies: 'next run', ...tier(3) },
  // ---- Game Director ---------------------------------------------------------------------
  { id: 'director.firstDecisionMs', group: 'Game Director', label: 'First decision after', help: 'Quiet time at the start of a run before the Director first acts.', unit: 'ms', min: 1000, max: 10000, step: 500, integer: true, applies: 'next run', get: (s) => s.director.firstDecisionMs, set: (s, v) => { s.director.firstDecisionMs = v; } },
  { id: 'director.roundMs', group: 'Game Director', label: 'One decision every', help: 'Time between Director decisions.', unit: 'ms', min: 2000, max: 10000, step: 500, integer: true, applies: 'next run', get: (s) => s.director.roundMs, set: (s, v) => { s.director.roundMs = v; } },
  { id: 'director.depthRounds', group: 'Game Director', label: 'Search depth', help: 'Rounds the Minimax search looks ahead (2 plies per round). Kept at 3 or less so the screen never stutters.', unit: 'rounds', min: 1, max: 3, step: 1, integer: true, applies: 'next run', get: (s) => s.director.depthRounds, set: (s, v) => { s.director.depthRounds = v; } },
  { id: 'director.epsilon', group: 'Game Director', label: 'Variety', help: 'Moves within this value of the best are picked at random, so runs are not identical.', unit: '', min: 0, max: 0.5, step: 0.05, applies: 'next run', get: (s) => s.director.epsilon, set: (s, v) => { s.director.epsilon = v; } },
  // ---- Orchestrator and the climax ---------------------------------------------------------
  { id: 'orchestrator.settleMs', group: 'Orchestrator and the climax', label: 'Quiet start', help: 'No horror event in this first part of a run.', unit: 'ms', min: 0, max: 15000, step: 500, integer: true, applies: 'next run', get: (s) => s.orchestrator.settleMs, set: (s, v) => { s.orchestrator.settleMs = v; } },
  { id: 'orchestrator.recoveryMs', group: 'Orchestrator and the climax', label: 'Quiet after tracking returns', help: 'No horror event this soon after tracking comes back.', unit: 'ms', min: 0, max: 10000, step: 500, integer: true, applies: 'next run', get: (s) => s.orchestrator.recoveryMs, set: (s, v) => { s.orchestrator.recoveryMs = v; } },
  { id: 'orchestrator.stallMs', group: 'Orchestrator and the climax', label: 'Frozen-camera limit', help: 'A camera feed silent this long during a run counts as tracking lost.', unit: 'ms', min: 500, max: 5000, step: 100, integer: true, applies: 'next run', get: (s) => s.orchestrator.stallMs, set: (s, v) => { s.orchestrator.stallMs = v; } },
  { id: 'climax.stableTrackingMs', group: 'Orchestrator and the climax', label: 'Stable tracking for the climax', help: 'The climax (the approach) needs tracking to have been steady this long.', unit: 'ms', min: 2000, max: 30000, step: 500, integer: true, applies: 'next run', get: (s) => s.climax.stableTrackingMs, set: (s, v) => { s.climax.stableTrackingMs = v; } },
  { id: 'climax.repeatPenalty', group: 'Orchestrator and the climax', label: 'Repeat-climax penalty', help: 'How much the Director avoids the climax for a returning participant who had it last time.', unit: '', min: 0, max: 1, step: 0.05, applies: 'next run', get: (s) => s.climax.repeatPenalty, set: (s, v) => { s.climax.repeatPenalty = v; } },
];

export const FIELD_BY_ID: ReadonlyMap<string, FieldSpec> = new Map(FIELDS.map((f) => [f.id, f]));
