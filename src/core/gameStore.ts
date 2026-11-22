import { EventBus } from './eventBus';
import { StateMachine } from './stateMachine';
import { Stopwatch, systemClock, type Clock } from './clock';
import { DEFAULT_SETTINGS } from './config';
import type { GamePhase } from './events';

export interface GameSnapshot {
  phase: GamePhase;
  participant: string;
  /** Final survival time of the last run, set when the run ends. */
  survivalMs: number;
  reducedEffects: boolean;
  volume: number;
  /** True while tracking is lost during a run: the timer is frozen. */
  paused: boolean;
  /** One-off message for the next screen, e.g. why a run was voided. */
  notice: string;
}

/**
 * Framework-free game state holder. React reads it through useSyncExternalStore,
 * but nothing in here imports React, so it can be tested on its own.
 */
export class GameStore {
  readonly bus: EventBus;
  private machine: StateMachine;
  private stopwatch: Stopwatch;
  private listeners = new Set<() => void>();
  private snapshot: GameSnapshot = {
    phase: 'WELCOME',
    participant: '',
    survivalMs: 0,
    reducedEffects: false,
    volume: DEFAULT_SETTINGS.audio.masterVolume,
    paused: false,
    notice: '',
  };

  constructor(bus: EventBus = new EventBus(), clock: Clock = systemClock) {
    this.bus = bus;
    this.stopwatch = new Stopwatch(clock);
    this.machine = new StateMachine((from, to) => {
      this.snapshot = { ...this.snapshot, phase: to, paused: false };
      this.bus.emit('PHASE_CHANGED', { from, to });
      this.notify();
    });
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): GameSnapshot => this.snapshot;

  /** Returns false (and changes nothing) if the transition is not legal. */
  go(to: GamePhase): boolean {
    return this.machine.transition(to);
  }

  setParticipant(name: string): void {
    this.update({ participant: name.trim() });
  }

  /** Live survival time in ms (monotonic clock). Read this from a timer loop, not from the snapshot. */
  elapsedMs(): number {
    return this.stopwatch.elapsed();
  }

  /** COUNTDOWN -> ACTIVE and start the survival stopwatch. */
  startRun(): boolean {
    if (!this.machine.can('ACTIVE')) return false;
    this.stopwatch.start();
    return this.go('ACTIVE');
  }

  /** ACTIVE -> ELIMINATED. Freezes the stopwatch first so the time is exact. */
  eliminate(): boolean {
    if (this.machine.phase !== 'ACTIVE') return false;
    this.update({ survivalMs: this.stopwatch.stop() });
    return this.go('ELIMINATED');
  }

  /** RESULT -> REGISTRATION with a clean slate for the next participant. */
  nextParticipant(): boolean {
    if (!this.machine.can('REGISTRATION')) return false;
    this.stopwatch.reset();
    this.update({ participant: '', survivalMs: 0 });
    return this.go('REGISTRATION');
  }

  /**
   * Operator reset: back to the start screen with a clean slate, from any screen except a live run
   * (cancel that first) and the elimination screen (let it finish).
   */
  returnToWelcome(): boolean {
    const p = this.machine.phase;
    if (p === 'ACTIVE' || p === 'ELIMINATED' || p === 'WELCOME') return false;
    if (p === 'CALIBRATION' || p === 'COUNTDOWN') this.go('REGISTRATION');
    this.stopwatch.reset();
    this.update({ participant: '', survivalMs: 0, notice: '' });
    return this.go('WELCOME');
  }

  /** Freeze or unfreeze the survival timer (tracking lost / found). Only during a run. */
  setPaused(p: boolean): void {
    if (this.machine.phase !== 'ACTIVE' || this.snapshot.paused === p) return;
    if (p) this.stopwatch.pause(); else this.stopwatch.resume();
    this.update({ paused: p });
  }

  /** ACTIVE -> REGISTRATION without a score (e.g. tracking lost for too long). */
  voidRun(notice: string): boolean {
    if (this.machine.phase !== 'ACTIVE') return false;
    this.stopwatch.reset();
    this.update({ participant: '', survivalMs: 0, notice });
    return this.go('REGISTRATION');
  }

  clearNotice(): void {
    if (this.snapshot.notice) this.update({ notice: '' });
  }

  setReducedEffects(on: boolean): void {
    this.update({ reducedEffects: on });
  }

  /** Volume is clamped to the safe maximum from config. */
  setVolume(v: number): void {
    const { maxVolume } = DEFAULT_SETTINGS.audio;
    this.update({ volume: Math.min(maxVolume, Math.max(0, v)) });
  }

  private update(patch: Partial<GameSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    this.notify();
  }

  private notify(): void {
    this.listeners.forEach((l) => l());
  }
}
