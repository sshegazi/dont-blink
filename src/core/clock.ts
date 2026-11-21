/** Monotonic high-resolution clock. Injectable so tests control time exactly. */
export interface Clock { now(): number }
export const systemClock: Clock = { now: () => performance.now() };

export class FakeClock implements Clock {
  private t = 0;
  now() { return this.t; }
  advance(ms: number) { this.t += ms; }
}

/**
 * Survival stopwatch on a monotonic clock, immune to wall-clock changes.
 * It can be paused (tracking lost) and resumed; paused time is not counted.
 */
export class Stopwatch {
  private accMs = 0;
  private segStart: number | null = null;
  private started = false;
  private stopped = false;
  constructor(private clock: Clock = systemClock) {}

  start() { this.accMs = 0; this.segStart = this.clock.now(); this.started = true; this.stopped = false; }
  pause() {
    if (this.segStart !== null) { this.accMs += this.clock.now() - this.segStart; this.segStart = null; }
  }
  resume() {
    if (this.started && !this.stopped && this.segStart === null) this.segStart = this.clock.now();
  }
  stop(): number {
    if (this.started && !this.stopped) { this.pause(); this.stopped = true; }
    return this.elapsed();
  }
  reset() { this.accMs = 0; this.segStart = null; this.started = false; this.stopped = false; }
  get running() { return this.segStart !== null; }
  get paused() { return this.started && !this.stopped && this.segStart === null; }
  elapsed(): number {
    return this.accMs + (this.segStart !== null ? this.clock.now() - this.segStart : 0);
  }
}
