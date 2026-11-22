import type { BlinkConfig } from './blinkDetector';
import type { Rng } from '../../core/random';

/**
 * A simulated participant: a model of a person staring at the screen, used instead of a webcam in demo mode.
 * It produces what the camera pipeline would produce for one frame (is a face there, how closed are the
 * eyes). Those numbers go through the SAME blink detector as a real camera, so the blink rule, the
 * tracking-loss rule and the kill-switch are all exercised for real. Pure logic: no DOM, no timers.
 *
 * What it does while a run is armed:
 *  - blinks, with a chance per second that grows with eye strain and jumps after a scare;
 *  - twitches: brief partial lid flickers (the lid dips a little, one or two frames) that must NOT end the run;
 *  - looks away now and then, which is tracking loss and must never count as a blink.
 * Before the run is armed (calibration, countdown) it holds still with its eyes open.
 */
export type SimProfileId = 'steady' | 'average' | 'nervous';

export interface SimProfile {
  id: SimProfileId;
  label: string;
  /** Chance per second of a deliberate blink when the run starts. */
  baseRate: number;
  /** The chance per second grows by this much every second of staring (dry, tired eyes). */
  strainRate: number;
  /** Extra chance per second right after a scare of weight 1; fades over scareFadeMs. */
  scareGain: number;
  scareFadeMs: number;
  /** Lid flickers per second that are not blinks. */
  twitchRate: number;
  /** Looking away: episodes per minute. */
  lookAwayPerMin: number;
}

export const SIM_PROFILES: Record<SimProfileId, SimProfile> = {
  steady:  { id: 'steady',  label: 'Steady stare', baseRate: 0.002, strainRate: 0.00010, scareGain: 0.010, scareFadeMs: 3500, twitchRate: 0.08, lookAwayPerMin: 0.5 },
  average: { id: 'average', label: 'Average',      baseRate: 0.004, strainRate: 0.00025, scareGain: 0.022, scareFadeMs: 4000, twitchRate: 0.12, lookAwayPerMin: 0.8 },
  nervous: { id: 'nervous', label: 'Nervous',      baseRate: 0.010, strainRate: 0.00050, scareGain: 0.045, scareFadeMs: 4500, twitchRate: 0.20, lookAwayPerMin: 1.2 },
};

export const SIM_PROFILE_IDS = Object.keys(SIM_PROFILES) as SimProfileId[];

export function isSimProfileId(x: unknown): x is SimProfileId {
  return typeof x === 'string' && Object.prototype.hasOwnProperty.call(SIM_PROFILES, x);
}

export type SimAction = 'watching' | 'blinking' | 'twitching' | 'away';

export interface SimFrame {
  faceFound: boolean;
  offAxis: boolean;
  /** Face width as a fraction of the frame (the real pipeline measures this from the landmarks). */
  faceWidth: number;
  left: number;
  right: number;
  action: SimAction;
}

export interface SimOptions {
  profile?: SimProfileId;
  /** Replaces parts of the chosen profile. For tests and tuning; the demo panel does not use it. */
  override?: Partial<SimProfile>;
  /** Total time spent looking away in one run is capped so a demo is not voided by the loss budget. */
  awayBudgetMs?: number;
}

/** Length of a look-away episode, ms. Always longer than the tracking grace so it shows as tracking loss. */
const AWAY_MS: readonly [number, number] = [800, 1600];
/** The longest stretch of real time one frame may account for. */
const MAX_STEP_MS = 1000;
/** A deliberate blink keeps the eyes shut at least this long. */
const DELIBERATE_BLINK_MIN_MS = 110;

export class SimulatedParticipant {
  readonly profile: SimProfile;
  private armed = false;
  private armedAt = 0;
  private last: number | null = null;
  private scareLevel = 0;
  private action: SimAction = 'watching';
  private actionEnd = 0;
  private actionFrames = 0;
  /** Frames in a row spent just watching. A new blink, twitch or look-away has to wait for a few (see settleGap). */
  private calmFrames = 0;
  private awayKind: 'turn' | 'leave' = 'leave';
  private awayTotalMs = 0;
  private awayBudgetMs: number;
  private openBias: number;
  private closedLevel = 0.9;
  private counts = { blinks: 0, twitches: 0, lookAways: 0 };

  constructor(private cfg: BlinkConfig, private rng: Rng, opts: SimOptions = {}) {
    this.profile = { ...SIM_PROFILES[opts.profile ?? 'average'], ...opts.override };
    this.awayBudgetMs = opts.awayBudgetMs ?? Math.max(0, Math.floor(cfg.lossBudgetMs * 0.6));
    this.openBias = 0.02 + this.rng() * 0.08; // each simulated face rests at a slightly different "open" score
  }

  get stats(): Readonly<{ blinks: number; twitches: number; lookAways: number }> { return this.counts; }
  get currentAction(): SimAction { return this.action; }

  /** The run starts: from now on the participant can blink, twitch and look away. */
  begin(t: number): void {
    this.armed = true;
    this.armedAt = t;
    this.scareLevel = 0;
    this.action = 'watching';
    this.actionFrames = 0;
    this.calmFrames = 0; // the detector is reset when the run is armed and needs a few frames to find the face again
    this.awayTotalMs = 0;
  }

  /** The run is over (blink, void or cancel). The participant holds still again. */
  end(): void {
    this.armed = false;
    this.action = 'watching';
  }

  /** Something frightening happened on screen. `weight` 1 is a typical event. Scares before begin() do not carry into the run. */
  scare(weight = 1): void {
    this.scareLevel = Math.min(4, this.scareLevel + Math.max(0, weight));
  }

  /** Chance per second of a deliberate blink at time `t` (exposed for tests and for tuning the profiles). */
  hazard(t: number): number {
    if (!this.armed) return 0;
    const p = this.profile;
    const stareSec = Math.max(0, t - this.armedAt) / 1000;
    return p.baseRate + p.strainRate * stareSec + p.scareGain * this.scareLevel;
  }

  /** Advances to time `t` (ms, monotonic) and returns what the camera pipeline would see. */
  frame(t: number): SimFrame {
    // Real elapsed time since the last frame, so a slow machine (few frames a second) does not slow the participant down.
    // A long gap, such as a suspended tab, counts as at most a second: it must not make a blink certain.
    const dt = this.last === null ? 0 : Math.min(MAX_STEP_MS, Math.max(0, t - this.last));
    this.last = t;
    this.scareLevel *= Math.exp(-dt / this.profile.scareFadeMs);
    const sec = dt / 1000;

    // 1. Finish what the participant is doing.
    const before = this.action;
    if (this.action !== 'watching') this.actionFrames++;
    if (this.action === 'blinking' && t >= this.actionEnd && this.actionFrames >= this.cfg.minFrames + 1) this.action = 'watching';
    else if (this.action === 'twitching' && this.actionFrames >= this.twitchFrames()) this.action = 'watching';
    else if (this.action === 'away' && t >= this.actionEnd) this.action = 'watching';

    if (before !== 'watching' && this.action === 'watching') this.calmFrames = 0;

    // 2. Maybe start something new (only during a run, one thing at a time, never back to back).
    if (this.armed && this.action === 'watching' && sec > 0 && this.calmFrames >= this.settleGap()) {
      const r = this.rng();
      const pBlink = 1 - Math.exp(-this.hazard(t) * sec);
      const pTwitch = this.twitchFrames() >= 1 ? 1 - Math.exp(-this.profile.twitchRate * sec) : 0;
      const pAway = this.awayTotalMs < this.awayBudgetMs ? 1 - Math.exp(-(this.profile.lookAwayPerMin / 60) * sec) : 0;
      if (r < pBlink) {
        this.action = 'blinking';
        this.actionFrames = 0;
        // Long enough that the detector's rule (frames AND milliseconds) is met at any frame rate.
        this.actionEnd = t + Math.max(DELIBERATE_BLINK_MIN_MS, this.cfg.minDurationMs + 40) + this.rng() * 90;
        this.closedLevel = 0.88 + this.rng() * 0.08;
        this.counts.blinks++;
      } else if (r < pBlink + pTwitch) {
        this.action = 'twitching';
        this.actionFrames = 0;
        // A partial flicker: the lid dips a little, well short of closing (a full closure IS a blink).
        this.closedLevel = this.openBias + 0.08 + this.rng() * 0.1;
        this.counts.twitches++;
      } else if (r < pBlink + pTwitch + pAway) {
        const ms = AWAY_MS[0] + this.rng() * (AWAY_MS[1] - AWAY_MS[0]);
        this.action = 'away';
        this.actionEnd = t + ms;
        this.awayKind = this.rng() < 0.5 ? 'turn' : 'leave';
        this.awayTotalMs += ms;
        this.counts.lookAways++;
      }
    }

    // 3. Render the frame for the current state.
    if (this.action === 'away') {
      return this.awayKind === 'turn'
        ? { faceFound: true, offAxis: true, faceWidth: 0.4, left: this.open(), right: this.open(), action: 'away' }
        : { faceFound: false, offAxis: false, faceWidth: 0, left: 0, right: 0, action: 'away' };
    }
    if (this.action === 'blinking' || this.action === 'twitching') {
      const jitter = this.action === 'twitching' ? 0.02 : 0.04;
      return {
        faceFound: true, offAxis: false, faceWidth: 0.4,
        left: Math.min(1, this.closedLevel + (this.rng() - 0.5) * jitter),
        right: Math.min(1, this.closedLevel + (this.rng() - 0.5) * jitter),
        action: this.action,
      };
    }
    this.calmFrames++;
    return { faceFound: true, offAxis: false, faceWidth: 0.4, left: this.open(), right: this.open(), action: 'watching' };
  }

  /**
   * Open-eyed, tracked frames needed between two things. Two flickers in a row would look like one long
   * closure to the detector, and a second look-away before the face has been re-found would hide the first.
   */
  private settleGap(): number { return this.cfg.settleFrames + 2; }

  /** Frames a twitch lasts: one or two (it is the depth, not the length, that keeps it from being a blink). */
  private twitchFrames(): number { return Math.max(1, Math.min(2, this.cfg.minFrames - 1)); }

  private open(): number {
    const noise = (this.rng() + this.rng() - 1) * 0.03;
    return Math.max(0, Math.min(this.cfg.openCeiling - 0.1, this.openBias + noise));
  }
}
