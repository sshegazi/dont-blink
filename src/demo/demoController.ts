import type { EventBus } from '../core/eventBus';
import type { GamePhase } from '../core/events';
import type { SimProfileId } from '../agents/vision/simulatedParticipant';
import type { SimulationOptions } from '../agents/vision/visionAgent';

/** Who the simulated participant is called on every screen. */
export const DEMO_NAME = 'SIMULATED PARTICIPANT';

/**
 * Whether a run is played but not stored, ranked or counted. True for Admin testing mode and for any run
 * played by a simulated participant: a simulation is never a visitor, so it must not reach the leaderboard.
 */
export function isUnrecordedRun(testingMode: boolean, simulated: boolean): boolean {
  return testingMode || simulated;
}

export interface DemoOptions {
  profile: SimProfileId;
  /** Seed for the simulated participant. Each run in a loop uses seed + run number. */
  seed: number;
  /** After the result screen, start another simulated run instead of going back to the start screen. */
  loop: boolean;
}

export interface DemoStatus {
  active: boolean;
  loop: boolean;
  profile: SimProfileId;
  /** Simulated runs that ended in a blink since the demo started. */
  runs: number;
  /** Why the demo last stopped ('' while it runs or before the first start). */
  message: string;
}

/** The slice of the game store the controller uses (a real GameStore fits). */
export interface DemoGame {
  readonly bus: EventBus;
  getSnapshot(): { phase: GamePhase };
  subscribe(listener: () => void): () => void;
  go(to: GamePhase): boolean;
  setParticipant(name: string): void;
  clearNotice(): void;
  startRun(): boolean;
  nextParticipant(): boolean;
  returnToWelcome(): boolean;
}

/** The slice of the Vision Agent the controller uses (a real VisionAgent fits). */
export interface DemoVision {
  useSimulation(opts: SimulationOptions | null): boolean;
  start(): Promise<void>;
  stop(): void;
  startCalibration(): void;
  getSnapshot(): { camera: 'off' | 'starting' | 'on' | 'error'; calibrated: boolean; calibration: { state: string } };
  subscribe(listener: () => void): () => void;
}

export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface DemoDelays {
  /** Pause on the calibration screen once the checks pass, so the audience can read them. */
  calibratedMs: number;
  /** If nobody started the run this long after the countdown began (the screen is not showing), the controller does. */
  countdownMs: number;
  /** Same fallback for the elimination screen (it normally moves on after 4 s by itself). */
  eliminationMs: number;
  /** How long the result screen stays up before the next run or the start screen. */
  resultMs: number;
}

export const DEFAULT_DEMO_DELAYS: DemoDelays = { calibratedMs: 800, countdownMs: 5000, eliminationMs: 5500, resultMs: 12_000 };

/** Several voided runs in a row mean something is wrong; stop instead of looping forever. */
const MAX_VOIDS_IN_A_ROW = 3;

export interface DemoDeps {
  game: DemoGame;
  vision: DemoVision;
  /** Cancels the run in progress with no score (the Orchestrator's operator cancel). */
  cancelRun(): void;
  timers?: Timers;
  delays?: Partial<DemoDelays>;
}

/**
 * Demo mode: plays a whole experiment with a simulated participant and no webcam. It does the
 * clicking a visitor would do (name, calibration, countdown) and then simply waits: the run ends
 * when the simulated participant blinks, through the normal blink path. The controller never emits
 * a blink or any other game event itself, and it has no way to delay or veto the kill-switch.
 *
 * Simulated runs are never saved: Vision reports `simulated`, and the app's recording rule skips them.
 */
export class DemoController {
  private status: DemoStatus = { active: false, loop: false, profile: 'average', runs: 0, message: '' };
  private listeners = new Set<() => void>();
  private cleanups: (() => void)[] = [];
  private timers: Timers;
  private delays: DemoDelays;
  private pending: { phase: GamePhase; handle: unknown } | null = null;
  private kickHandle: unknown = null;
  private seed = 1;
  private attempt = 0;
  private voids = 0;
  private operatorCancelled = false;
  private busy = false;
  private dirty = false;

  constructor(private deps: DemoDeps) {
    this.timers = deps.timers ?? { setTimeout: (fn, ms) => window.setTimeout(fn, ms), clearTimeout: (h) => window.clearTimeout(h as number) };
    this.delays = { ...DEFAULT_DEMO_DELAYS, ...deps.delays };
  }

  subscribe = (l: () => void): (() => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  getSnapshot = (): DemoStatus => this.status;
  get active(): boolean { return this.status.active; }

  /** Starts a demo from the start, sign-up or result screen. Returns false (and says why) when a run is in the way. */
  start(opts: DemoOptions): boolean {
    if (this.status.active) return false;
    const phase = this.deps.game.getSnapshot().phase;
    if (phase !== 'WELCOME' && phase !== 'REGISTRATION' && phase !== 'RESULT') {
      this.set({ message: 'Finish or cancel the current run before starting a demo.' });
      return false;
    }
    this.seed = opts.seed >>> 0;
    this.attempt = 0;
    this.voids = 0;
    this.operatorCancelled = false;
    this.set({ active: true, loop: opts.loop, profile: opts.profile, runs: 0, message: '' });

    const { game, vision } = this.deps;
    this.cleanups.push(game.subscribe(() => this.kick()), vision.subscribe(() => this.kick()));
    this.cleanups.push(game.bus.on('EXPERIMENT_TERMINATED', ({ cause }) => {
      if (cause === 'blink') { this.voids = 0; this.set({ runs: this.status.runs + 1 }); }
      else if (cause === 'admin_reset') this.operatorCancelled = true;
      else this.voids++;
    }));

    if (phase === 'WELCOME') game.go('REGISTRATION');
    else if (phase === 'RESULT') game.nextParticipant();
    else this.kick();
    return true;
  }

  /** Ends the demo and puts the game back on the start screen (a run in progress is cancelled, no score). */
  stop(message = ''): void {
    if (!this.status.active) return;
    this.status = { ...this.status, active: false, message };
    this.clearPending();
    if (this.kickHandle !== null) { this.timers.clearTimeout(this.kickHandle); this.kickHandle = null; }
    this.cleanups.forEach((c) => c());
    this.cleanups = [];

    const { game, vision } = this.deps;
    const phase = game.getSnapshot().phase;
    if (phase === 'ACTIVE') this.deps.cancelRun();
    if (phase === 'ELIMINATED') {
      // The run is over, so let it finish. The elimination screen moves on to the result by itself, but only
      // while it is showing: if the operator is on another page nothing would, so this is the fallback.
      this.timers.setTimeout(() => { if (game.getSnapshot().phase === 'ELIMINATED') game.go('RESULT'); }, this.delays.eliminationMs);
    } else {
      vision.stop();
      game.returnToWelcome();
    }
    vision.stop();
    vision.useSimulation(null);
    this.publish();
  }

  // ---------------------------------------------------------------- internals

  /**
   * Asks for a reaction soon. The controller never acts inside the call stack of a game or vision change:
   * those happen in the middle of a phase change that other agents are still handling, and moving the
   * game on from there would deliver their events out of order.
   */
  private kick(): void {
    if (this.kickHandle !== null || !this.status.active) return;
    this.kickHandle = this.timers.setTimeout(() => { this.kickHandle = null; this.react(); }, 0);
  }

  /** Re-entrant safe: a transition made inside one reaction is handled by the next pass of the loop. */
  private react(): void {
    if (!this.status.active) return;
    if (this.busy) { this.dirty = true; return; }
    this.busy = true;
    try {
      do { this.dirty = false; this.once(); } while (this.dirty && this.status.active);
    } finally { this.busy = false; }
  }

  private once(): void {
    const { game } = this.deps;
    const phase = game.getSnapshot().phase;
    if (this.pending && this.pending.phase !== phase) this.clearPending();

    switch (phase) {
      case 'WELCOME':
        this.stop('The start screen was shown again, so the demo stopped.');
        break;
      case 'REGISTRATION':
        this.signUp();
        break;
      case 'CALIBRATION':
        this.calibrate();
        break;
      case 'COUNTDOWN':
        this.after('COUNTDOWN', this.delays.countdownMs, () => game.startRun());
        break;
      case 'ELIMINATED':
        this.after('ELIMINATED', this.delays.eliminationMs, () => game.go('RESULT'));
        break;
      case 'RESULT':
        this.after('RESULT', this.delays.resultMs, () => this.status.loop ? game.nextParticipant() : this.stop('The demo run is over.'));
        break;
      default: // ACTIVE: nothing to do, the simulated participant plays by itself
        break;
    }
  }

  private signUp(): void {
    const { game, vision } = this.deps;
    if (this.operatorCancelled) return this.stop('The operator cancelled the run, so the demo stopped.');
    // A single demo run is over once its result has been shown; someone pressing "Next participant" ends the demo too.
    if (!this.status.loop && this.status.runs >= 1) return this.stop('The demo run is over.');
    if (this.voids >= MAX_VOIDS_IN_A_ROW) return this.stop(`${MAX_VOIDS_IN_A_ROW} runs in a row were voided, so the demo stopped.`);
    vision.stop();
    const ok = vision.useSimulation({ profile: this.status.profile, seed: this.seed + this.attempt++ });
    if (!ok) return this.stop('The camera source could not be switched to the simulation.');
    game.clearNotice();
    game.setParticipant(DEMO_NAME);
    game.go('CALIBRATION');
  }

  private calibrate(): void {
    const { game, vision } = this.deps;
    const v = vision.getSnapshot();
    if (v.camera === 'off') { void vision.start(); return; } // the simulation starts synchronously
    if (v.camera === 'error') return this.stop('The simulation could not start.');
    if (v.camera !== 'on') return;
    if (v.calibration.state === 'idle' && !v.calibrated) vision.startCalibration();
    if (v.calibrated) this.after('CALIBRATION', this.delays.calibratedMs, () => game.go('COUNTDOWN'));
  }

  /** Runs `fn` once, `ms` after this phase was first seen. Re-checking the same phase keeps the existing timer. */
  private after(phase: GamePhase, ms: number, fn: () => void): void {
    if (this.pending?.phase === phase) return;
    const handle = this.timers.setTimeout(() => {
      this.pending = null;
      if (this.status.active && this.deps.game.getSnapshot().phase === phase) { fn(); this.kick(); }
    }, ms);
    this.pending = { phase, handle };
  }

  private clearPending(): void {
    if (this.pending) this.timers.clearTimeout(this.pending.handle);
    this.pending = null;
  }

  private set(patch: Partial<DemoStatus>): void {
    this.status = { ...this.status, ...patch };
    this.publish();
  }

  private publish(): void { this.listeners.forEach((l) => l()); }
}
