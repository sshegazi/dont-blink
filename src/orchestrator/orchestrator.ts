import type { GameStore } from '../core/gameStore';
import { DEFAULT_SETTINGS } from '../core/config';
import { systemClock, type Clock } from '../core/clock';

/** The slice of the Vision Agent the Orchestrator controls. A fake can stand in during tests. */
export interface VisionControl {
  arm(): void;
  disarm(): void;
  stop(): void;
}

/**
 * Orchestrator (early version, grows in Phase 7). It owns the rules that must never be negotiated:
 *  - FAST PATH: a confirmed blink during a run ends it immediately, in the same call stack.
 *  - Tracking loss freezes the timer. It is never a blink. Too much loss voids the run.
 *  - The camera is switched off as soon as the run is over.
 */
export class Orchestrator {
  private lostAt: number | null = null;
  private lossTotal = 0;

  constructor(
    private game: GameStore,
    private vision: VisionControl,
    private clock: Clock = systemClock,
    private lossBudgetMs = DEFAULT_SETTINGS.blink.lossBudgetMs,
    autoTick = true,
  ) {
    const bus = game.bus;

    bus.on('BLINK_CONFIRMED', () => {
      if (game.getSnapshot().phase !== 'ACTIVE') return;
      this.vision.disarm();
      game.eliminate();
    });

    bus.on('PHASE_CHANGED', ({ from, to }) => {
      if (to === 'ACTIVE') {
        this.lostAt = null;
        this.lossTotal = 0;
        this.vision.arm();
      }
      if (from === 'ACTIVE') this.vision.disarm();
      if (to === 'ELIMINATED' || to === 'RESULT' || to === 'REGISTRATION' || to === 'WELCOME') this.vision.stop();
    });

    bus.on('TRACKING_LOST', () => {
      if (game.getSnapshot().phase !== 'ACTIVE' || game.getSnapshot().paused) return;
      this.lostAt = this.clock.now();
      game.setPaused(true);
    });

    bus.on('FACE_DETECTED', () => {
      if (game.getSnapshot().phase !== 'ACTIVE' || !game.getSnapshot().paused) return;
      this.endLoss();
      game.setPaused(false);
    });

    if (autoTick && typeof window !== 'undefined') window.setInterval(() => this.tick(), 250);
  }

  /** Enforces the loss budget. Called by a timer in the browser, by hand in tests. */
  tick(): void {
    const snap = this.game.getSnapshot();
    if (snap.phase !== 'ACTIVE' || !snap.paused || this.lostAt === null) return;
    if (this.lossTotal + (this.clock.now() - this.lostAt) >= this.lossBudgetMs) {
      this.vision.disarm();
      this.game.voidRun('Tracking was lost for too long, so that run did not count. Please try again.');
    }
  }

  private endLoss(): void {
    if (this.lostAt !== null) this.lossTotal += this.clock.now() - this.lostAt;
    this.lostAt = null;
  }
}
