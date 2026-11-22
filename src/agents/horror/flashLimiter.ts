import { HARD_MAX_FLASHES_PER_SECOND } from '../../core/config';

/**
 * Photosensitivity guard (CLAUDE.md hard rule 6): at most N luminance flashes in any 1-second
 * window. A flash that would break the limit is DENIED; the caller then shows a soft version of
 * the cue (a slow fade with no brightness jump) instead of skipping the event.
 *
 * The window is sliding, not per calendar second, so 3 flashes at 0.9 s and 3 more at 1.1 s are
 * not allowed. 3 per second is the common guideline ceiling for general flashing (WCAG 2.3.1
 * "three flashes"); the value lives in config so the exhibition can lower it.
 */
export class FlashLimiter {
  private times: number[] = [];
  private maxPerSecond: number;

  /** `maxPerSecond` can never exceed the hard cap of 3 (CLAUDE.md rule 6), whatever is passed in. */
  constructor(maxPerSecond: number, private windowMs = 1000) {
    this.maxPerSecond = FlashLimiter.clamp(maxPerSecond);
  }

  private static clamp(n: number): number {
    if (Number.isNaN(n)) return 0; // nonsense means no flashes, the safe side
    return Math.min(HARD_MAX_FLASHES_PER_SECOND, Math.max(0, Math.floor(n)));
  }

  /** Records and returns true if a flash may happen at time `now` (ms, monotonic). */
  tryFlash(now: number): boolean {
    this.times = this.times.filter((t) => now - t < this.windowMs);
    if (this.times.length >= this.maxPerSecond) return false;
    this.times.push(now);
    return true;
  }

  /** Flashes counted in the window ending at `now`. */
  countAt(now: number): number {
    return this.times.filter((t) => now - t < this.windowMs).length;
  }

  setMax(n: number): void { this.maxPerSecond = FlashLimiter.clamp(n); }

  get max(): number { return this.maxPerSecond; }
}
