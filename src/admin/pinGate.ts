import type { Clock } from '../core/clock';
import { sha256Hex } from './sha256';
import type { KeyValueStore } from './keyValueStore';

const KEY = 'dont-blink.admin.pin';
const LOCK_KEY = 'dont-blink.admin.lockout';

export const PIN_PATTERN = /^\d{4,8}$/;
/** Wrong tries allowed before the first lockout. */
export const FREE_ATTEMPTS = 3;
export const FIRST_LOCKOUT_MS = 30_000;
export const MAX_LOCKOUT_MS = 300_000;
export const DEFAULT_AUTO_LOCK_MS = 300_000;

/** 0 until FREE_ATTEMPTS wrong tries in a row, then 30 s, doubling with each further wrong try, up to 5 min. */
export function lockoutMs(failures: number): number {
  if (failures < FREE_ATTEMPTS) return 0;
  return Math.min(MAX_LOCKOUT_MS, FIRST_LOCKOUT_MS * 2 ** (failures - FREE_ATTEMPTS));
}

export type UnlockResult = 'ok' | 'wrong' | 'locked';
export type ChangePinResult = 'ok' | 'wrong_current' | 'invalid' | 'locked' | 'not_unlocked';

export interface PinGateSnapshot {
  unlocked: boolean;
  /** True until the PIN has been changed from the factory PIN: the screen warns about it. */
  usingDefaultPin: boolean;
  failures: number;
  /** Milliseconds of lockout left (0 when not locked out). */
  lockedForMs: number;
  /** Milliseconds until the screen locks itself for inactivity (null when locked). */
  autoLockInMs: number | null;
}

export interface PinGateOptions {
  storage: KeyValueStore;
  /** Monotonic clock: the inactivity timer. */
  clock: Clock;
  /** Wall clock: lockouts must survive a page reload, and performance.now() restarts at every load. */
  wall?: () => number;
  /** The factory PIN, used until the operator sets their own. */
  defaultPin: () => string;
  autoLockMs?: number;
  /** Salt source for a newly set PIN. */
  makeSalt?: () => string;
}

/**
 * The PIN screen in front of Admin Mode.
 *
 * What it is: a door for visitors at an exhibition stand. A wrong PIN costs time (30 s after the third
 * miss, doubling to 5 min), the lockout survives a reload, and the screen locks itself after 5 idle
 * minutes. A PIN the operator sets is stored salted and hashed, not in clear text.
 *
 * What it is not: security against someone who controls the browser. Anyone with developer tools can
 * clear this browser's storage. The app is local-only; the data is names and times (docs/admin-mode.md).
 */
export class PinGate {
  private unlocked = false;
  private lastActivity = 0;
  private listeners = new Set<() => void>();
  private snap!: PinGateSnapshot;
  private autoLockMs: number;
  private wall: () => number;
  private makeSalt: () => string;

  constructor(private o: PinGateOptions) {
    this.autoLockMs = o.autoLockMs ?? DEFAULT_AUTO_LOCK_MS;
    this.wall = o.wall ?? (() => Date.now());
    this.makeSalt = o.makeSalt ?? (() => Math.random().toString(36).slice(2) + Date.now().toString(36));
    this.publish();
  }

  subscribe = (l: () => void): (() => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  getSnapshot = (): PinGateSnapshot => this.snap;

  tryUnlock(pin: string): UnlockResult {
    if (this.lockedForMs() > 0) { this.publish(); return 'locked'; }
    if (this.matches(pin)) {
      this.unlocked = true;
      this.lastActivity = this.o.clock.now();
      this.saveLock(0, 0);
      this.publish();
      return 'ok';
    }
    const failures = this.readLock().failures + 1;
    this.saveLock(failures, lockoutMs(failures) > 0 ? this.wall() + lockoutMs(failures) : 0);
    this.publish();
    return 'wrong';
  }

  lock(): void {
    if (!this.unlocked) return;
    this.unlocked = false;
    this.publish();
  }

  /** Any operator activity on the admin screen: keeps it unlocked. */
  touch(): void {
    if (!this.unlocked) return;
    this.lastActivity = this.o.clock.now();
  }

  /** Call about once a second while the admin screen is open: locks the screen after the idle time. */
  tick(): void {
    if (this.unlocked && this.o.clock.now() - this.lastActivity >= this.autoLockMs) this.unlocked = false;
    this.publish();
  }

  changePin(current: string, next: string): ChangePinResult {
    if (!this.unlocked) return 'not_unlocked';
    if (this.lockedForMs() > 0) return 'locked';
    if (!this.matches(current)) {
      const failures = this.readLock().failures + 1;
      this.saveLock(failures, lockoutMs(failures) > 0 ? this.wall() + lockoutMs(failures) : 0);
      this.publish();
      return 'wrong_current';
    }
    if (!PIN_PATTERN.test(next)) return 'invalid';
    const salt = this.makeSalt();
    this.o.storage.set(KEY, JSON.stringify({ salt, hash: sha256Hex(`${salt}:${next}`) }));
    this.touch();
    this.publish();
    return 'ok';
  }

  /** Back to the factory PIN (used by tests and by a documented manual reset). */
  resetToDefault(): void {
    this.o.storage.remove(KEY);
    this.o.storage.remove(LOCK_KEY);
    this.publish();
  }

  // ---- internals ------------------------------------------------------------------------
  private matches(pin: string): boolean {
    const stored = this.readPin();
    if (!stored) return pin === this.o.defaultPin();
    return sha256Hex(`${stored.salt}:${pin}`) === stored.hash;
  }

  private readPin(): { salt: string; hash: string } | null {
    const raw = this.o.storage.get(KEY);
    if (!raw) return null;
    try {
      const v = JSON.parse(raw) as { salt?: unknown; hash?: unknown };
      return typeof v.salt === 'string' && typeof v.hash === 'string' ? { salt: v.salt, hash: v.hash } : null;
    } catch { return null; }
  }

  private readLock(): { failures: number; until: number } {
    try {
      const v = JSON.parse(this.o.storage.get(LOCK_KEY) ?? 'null') as { failures?: unknown; until?: unknown } | null;
      const failures = typeof v?.failures === 'number' && v.failures > 0 ? Math.floor(v.failures) : 0;
      const until = typeof v?.until === 'number' ? v.until : 0;
      return { failures, until };
    } catch { return { failures: 0, until: 0 }; }
  }

  private saveLock(failures: number, until: number): void {
    if (failures === 0) this.o.storage.remove(LOCK_KEY);
    else this.o.storage.set(LOCK_KEY, JSON.stringify({ failures, until }));
  }

  private lockedForMs(): number {
    const left = this.readLock().until - this.wall();
    // A wall clock set backwards must not stretch the lockout beyond its maximum.
    return Math.max(0, Math.min(MAX_LOCKOUT_MS, left));
  }

  private publish(): void {
    this.snap = {
      unlocked: this.unlocked,
      usingDefaultPin: this.readPin() === null,
      failures: this.readLock().failures,
      lockedForMs: this.lockedForMs(),
      autoLockInMs: this.unlocked ? Math.max(0, this.autoLockMs - (this.o.clock.now() - this.lastActivity)) : null,
    };
    this.listeners.forEach((l) => l());
  }
}
