import type { ThreatLevel } from './events';

export interface Settings {
  blink: {
    /** Eye-closure score (0 open .. 1 closed) at or above which an eye counts as closed. */
    threshold: number;
    /** Either eye closing counts (a wink is a blink). Off = both eyes must close. */
    winks: boolean;
    /** A quick rise of at least this above the eye's own open level counts as closed (fast, partial blinks). */
    jump: number;
    /** This far past the threshold (or past the jump) is unmistakable: one frame is enough. */
    deepMargin: number;
    /** Eyelid gap below this share of the calibrated open gap counts as closed. */
    earClosed: number;
    /** How fast each eye's open level follows slow changes (per frame, 0..1). */
    baselineRate: number;
    /** Consecutive closed frames needed when the closure is not unmistakable. */
    minFrames: number;
    /** ...and for at least this long, so frame rate cannot change the rule. */
    minDurationMs: number;
    /** A face missing for less than this is a glitch, not a loss. */
    trackingGraceMs: number;
    /** Frames to ignore after a face (re)appears, because first frames are unreliable. */
    settleFrames: number;
    /** During calibration, any eye score above this means "not open": restart. */
    openCeiling: number;
    calibrationMs: number;
    calibrationMinSamples: number;
    /** Calibrated threshold = max(threshold, p95 of open-eye scores + margin), capped. */
    thresholdMargin: number;
    maxThreshold: number;
    /** Head turn (0 = straight, 0.5 = very turned) beyond which eye scores are not trusted. */
    maxOffAxisYaw: number;
    /** Face width as a fraction of the frame: allowed range for a good position. */
    minFaceWidth: number;
    maxFaceWidth: number;
    /** Total tracking-loss time in one run before the run is voided. */
    lossBudgetMs: number;
  };
  audio: { masterVolume: number; maxVolume: number };
  horror: { intensityScale: number; maxFlashesPerSecond: number };
  difficulty: { tiers: { level: ThreatLevel; fromMs: number }[] };
  director: {
    /** One Director decision per round of survival time. */
    roundMs: number;
    /** First decision this long after the run starts (a short grace period). */
    firstDecisionMs: number;
    /** Search depth in rounds (2 plies per round). */
    depthRounds: number;
    /** Root actions within this value of the best are sampled at random. */
    epsilon: number;
  };
  orchestrator: {
    /** No horror event in the first part of a run, so the player can settle in. */
    settleMs: number;
    /** No horror event this soon after tracking returns: scaring someone who is repositioning is unfair. */
    recoveryMs: number;
    /** Camera feed silent this long during a run = frozen feed, treated like tracking loss. */
    stallMs: number;
  };
  pacing: {
    /**
     * Exhibition pacing: once the run is past CALM, if no jumpscare has happened for this long (or none
     * yet), the teaser events step aside so the Director must choose a scare, the Watcher, or waiting.
     */
    scareDueMs: number;
    /** Overtime starts here: light surges and the Watcher's return become possible, and scares come faster. */
    overtimeMs: number;
    /** In overtime, a jumpscare is due after this long without one. */
    overtimeScareDueMs: number;
    /** CLIMAX-FIRST holds other scares back for the approach at most this long without a scare (a live camera can
     *  keep the approach from being possible; the run must never go quiet waiting for it). */
    climaxWaitMs: number;
  };
  climax: {
    /** The climax (the approach) needs tracking to have been stable this long. */
    stableTrackingMs: number;
    /** Director penalty on the climax for a participant who had it on their previous attempt. */
    repeatPenalty: number;
  };
  admin: { pin: string; testingMode: boolean };
}

/** CLAUDE.md hard rule 6. No setting, screen or import can raise the flash rate above this. */
export const HARD_MAX_FLASHES_PER_SECOND = 3;

/** A fresh copy of the factory values. Admin Mode compares against it and resets to it. */
export function factorySettings(): Settings {
  return {
    blink: {
      threshold: 0.42, winks: true, jump: 0.28, deepMargin: 0.15, earClosed: 0.6, baselineRate: 0.12,
      minFrames: 2, minDurationMs: 0, trackingGraceMs: 400, settleFrames: 3,
      openCeiling: 0.4, calibrationMs: 2500, calibrationMinSamples: 25, thresholdMargin: 0.18,
      maxThreshold: 0.6, maxOffAxisYaw: 0.35, minFaceWidth: 0.2, maxFaceWidth: 0.65, lossBudgetMs: 5000,
    },
    audio: { masterVolume: 0.5, maxVolume: 0.8 },
    horror: { intensityScale: 1, maxFlashesPerSecond: 3 },
    difficulty: { tiers: [
      { level: 'CALM', fromMs: 0 }, { level: 'UNEASY', fromMs: 6_000 },
      { level: 'DANGER', fromMs: 16_000 }, { level: 'CRITICAL', fromMs: 35_000 },
    ] },
    director: { roundMs: 3000, firstDecisionMs: 2000, depthRounds: 3, epsilon: 0.2 },
    orchestrator: { settleMs: 2000, recoveryMs: 3000, stallMs: 1500 },
    pacing: { scareDueMs: 11_000, overtimeMs: 60_000, overtimeScareDueMs: 6_000, climaxWaitMs: 20_000 },
    climax: { stableTrackingMs: 10_000, repeatPenalty: 0.6 },
    admin: { pin: '1234', testingMode: false },
  };
}

/**
 * The live settings. Agents read this object while they run, and Admin Mode changes it IN PLACE
 * (never replaces the sub-objects), so a change reaches every agent that holds a reference.
 */
export const DEFAULT_SETTINGS: Settings = factorySettings();

export function threatForSurvival(ms: number, s: Settings = DEFAULT_SETTINGS): ThreatLevel {
  let current: ThreatLevel = s.difficulty.tiers[0]!.level;
  for (const t of s.difficulty.tiers) if (ms >= t.fromMs) current = t.level;
  return current;
}
