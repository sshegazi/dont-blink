import { factorySettings, type Settings } from '../core/config';
import { FIELDS, FIELD_BY_ID } from './settingsSpec';
import type { KeyValueStore } from './keyValueStore';

const KEY = 'dont-blink.admin.settings';
const VERSION = 1;

export type Values = Record<string, number>;
export type Errors = Record<string, string>;

export type ApplyResult =
  | { ok: true }
  | { ok: false; reason: 'run_active' }
  | { ok: false; reason: 'invalid'; errors: Errors };

const round = (n: number) => Math.round(n * 1e6) / 1e6;

/** Checks every value against its own range and against its neighbours. Pure: no store, no clock. */
export function validate(values: Values): Errors {
  const errors: Errors = {};
  for (const f of FIELDS) {
    const v = values[f.id];
    if (typeof v !== 'number' || !Number.isFinite(v)) { errors[f.id] = 'Enter a number.'; continue; }
    if (f.integer && !Number.isInteger(v)) { errors[f.id] = 'Enter a whole number.'; continue; }
    if (v < f.min || v > f.max) errors[f.id] = `Must be between ${f.min} and ${f.max}.`;
  }
  const v = (id: string) => values[id] as number;
  const bad = (id: string) => id in errors;
  if (!bad('difficulty.UNEASY') && !bad('difficulty.DANGER') && v('difficulty.UNEASY') >= v('difficulty.DANGER')) errors['difficulty.DANGER'] = 'Must be later than UNEASY.';
  if (!bad('difficulty.DANGER') && !bad('difficulty.CRITICAL') && v('difficulty.DANGER') >= v('difficulty.CRITICAL')) errors['difficulty.CRITICAL'] = 'Must be later than DANGER.';
  if (!bad('blink.minFaceWidth') && !bad('blink.maxFaceWidth') && v('blink.minFaceWidth') >= v('blink.maxFaceWidth')) errors['blink.maxFaceWidth'] = 'Must be larger than the smallest face.';
  if (!bad('blink.threshold') && !bad('blink.maxThreshold') && v('blink.threshold') > v('blink.maxThreshold')) errors['blink.maxThreshold'] = 'Must not be lower than the eye-closed score.';
  if (!bad('blink.openCeiling') && !bad('blink.threshold') && v('blink.openCeiling') > v('blink.threshold')) errors['blink.openCeiling'] = 'Must not be higher than the eye-closed score.';
  if (!bad('audio.masterVolume') && !bad('audio.maxVolume') && v('audio.masterVolume') > v('audio.maxVolume')) errors['audio.masterVolume'] = 'Must not be above the volume ceiling.';
  return errors;
}

export interface SettingsStoreOptions {
  /** Return false while a run is in progress: a run never changes its rules half way. */
  canChange?: () => boolean;
}

/**
 * Admin-editable settings. The live Settings object is changed IN PLACE, so every agent that holds a
 * reference to a part of it (and most do) sees the new value. Saved values live in browser storage and
 * are re-applied at the next start, before any agent is built, so the ones an agent copies at startup
 * also take effect.
 *
 * Only values that differ from the factory values are saved, so a later change to a factory default
 * still reaches a laptop that never touched that setting. Testing mode is never saved.
 */
export class SettingsStore {
  private factory = factorySettings();
  private listeners = new Set<() => void>();
  private version = 0;

  constructor(private live: Settings, private storage: KeyValueStore, private opts: SettingsStoreOptions = {}) {}

  subscribe = (l: () => void): (() => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  /** Changes whenever a setting or testing mode changes: for useSyncExternalStore. */
  getSnapshot = (): number => this.version;

  /** Current value of every editable setting. */
  values(): Values {
    return Object.fromEntries(FIELDS.map((f) => [f.id, round(f.get(this.live))]));
  }
  factoryValues(): Values {
    return Object.fromEntries(FIELDS.map((f) => [f.id, round(f.get(this.factory))]));
  }
  /** Ids whose current value is not the factory value. */
  modified(): string[] {
    const cur = this.values(); const fac = this.factoryValues();
    return FIELDS.filter((f) => cur[f.id] !== fac[f.id]).map((f) => f.id);
  }

  get testingMode(): boolean { return this.live.admin.testingMode; }

  /** Reads saved values at startup. A damaged or inconsistent file is ignored as a whole: factory values stay. */
  load(): { applied: number; problem: string | null } {
    const raw = this.storage.get(KEY);
    if (!raw) return { applied: 0, problem: null };
    let saved: Values;
    try {
      const parsed = JSON.parse(raw) as { v?: unknown; values?: unknown };
      if (parsed.v !== VERSION || !parsed.values || typeof parsed.values !== 'object') throw new Error('unknown format');
      saved = parsed.values as Values;
    } catch { return { applied: 0, problem: 'Saved settings could not be read, so the factory settings are in use.' }; }
    const merged = { ...this.factoryValues() };
    let n = 0;
    for (const [id, val] of Object.entries(saved)) if (FIELD_BY_ID.has(id) && typeof val === 'number') { merged[id] = val; n++; }
    if (Object.keys(validate(merged)).length > 0) return { applied: 0, problem: 'Saved settings were out of range, so the factory settings are in use.' };
    this.write(merged);
    this.version++;
    return { applied: n, problem: null };
  }

  /** Validates, applies to the live settings and saves. `patch` may hold only some fields. */
  apply(patch: Values): ApplyResult {
    if (this.opts.canChange && !this.opts.canChange()) return { ok: false, reason: 'run_active' };
    const merged = { ...this.values(), ...patch };
    const errors = validate(merged);
    if (Object.keys(errors).length > 0) return { ok: false, reason: 'invalid', errors };
    this.write(merged);
    this.persist(merged);
    this.changed();
    return { ok: true };
  }

  resetAll(): ApplyResult {
    return this.apply(this.factoryValues());
  }

  /** Test runs are played but not stored. Never saved: a reload always returns to normal. */
  setTestingMode(on: boolean): void {
    if (this.live.admin.testingMode === on) return;
    this.live.admin.testingMode = on;
    this.changed();
  }

  // ---- internals ----------------------------------------------------------------------
  private write(values: Values): void {
    for (const f of FIELDS) f.set(this.live, values[f.id] as number);
  }

  private persist(values: Values): void {
    const fac = this.factoryValues();
    const diff = Object.fromEntries(Object.entries(values).filter(([id, v]) => v !== fac[id]));
    if (Object.keys(diff).length === 0) this.storage.remove(KEY);
    else this.storage.set(KEY, JSON.stringify({ v: VERSION, values: diff }));
  }

  private changed(): void {
    this.version++;
    this.listeners.forEach((l) => l());
  }
}
