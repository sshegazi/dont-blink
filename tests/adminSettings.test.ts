import { describe, it, expect } from 'vitest';
import { factorySettings, DEFAULT_SETTINGS, HARD_MAX_FLASHES_PER_SECOND } from '../src/core/config';
import { FIELDS, FIELD_BY_ID } from '../src/admin/settingsSpec';
import { SettingsStore, validate } from '../src/admin/settingsStore';
import { MemoryKeyValueStore } from '../src/admin/keyValueStore';

const KEY = 'dont-blink.admin.settings';
function setup(canChange: () => boolean = () => true) {
  const live = factorySettings();
  const storage = new MemoryKeyValueStore();
  const store = new SettingsStore(live, storage, { canChange });
  return { live, storage, store };
}
const factoryValues = () => new SettingsStore(factorySettings(), new MemoryKeyValueStore()).values();

describe('Settings spec', () => {
  it('has unique ids and every factory value is inside its own allowed range', () => {
    expect(new Set(FIELDS.map((f) => f.id)).size).toBe(FIELDS.length);
    expect(validate(factoryValues())).toEqual({});
  });
  it('get and set agree for every field', () => {
    for (const f of FIELDS) {
      const s = factorySettings();
      const v = f.min;
      f.set(s, v);
      expect(f.get(s)).toBe(v);
    }
  });
  it('the flash rate can never be set above the hard cap of 3', () => {
    expect(HARD_MAX_FLASHES_PER_SECOND).toBe(3);
    expect(FIELD_BY_ID.get('horror.maxFlashesPerSecond')!.max).toBe(3);
    expect(validate({ ...factoryValues(), 'horror.maxFlashesPerSecond': 4 })['horror.maxFlashesPerSecond']).toBeDefined();
  });
  it('DEFAULT_SETTINGS starts out equal to the factory values', () => {
    expect(DEFAULT_SETTINGS.blink).toEqual(factorySettings().blink);
    expect(DEFAULT_SETTINGS.difficulty).toEqual(factorySettings().difficulty);
  });
});

describe('Validation', () => {
  const base = factoryValues();
  it('rejects values outside the range, fractions in whole-number fields, and non-numbers', () => {
    expect(validate({ ...base, 'blink.threshold': 0.99 })['blink.threshold']).toMatch(/between/);
    expect(validate({ ...base, 'blink.minFrames': 2.5 })['blink.minFrames']).toMatch(/whole/);
    expect(validate({ ...base, 'blink.minFrames': NaN })['blink.minFrames']).toMatch(/number/);
    expect(validate({ ...base, 'blink.minFrames': Infinity })['blink.minFrames']).toMatch(/number/);
    expect(validate({ ...base, 'blink.lossBudgetMs': undefined as unknown as number })['blink.lossBudgetMs']).toMatch(/number/);
  });
  it('difficulty levels must keep their order', () => {
    expect(validate({ ...base, 'difficulty.UNEASY': 50_000 })['difficulty.DANGER']).toMatch(/later than UNEASY/);
    expect(validate({ ...base, 'difficulty.DANGER': 80_000 })['difficulty.CRITICAL']).toMatch(/later than DANGER/);
    expect(validate({ ...base, 'difficulty.UNEASY': 20_000, 'difficulty.DANGER': 45_000, 'difficulty.CRITICAL': 90_000 })).toEqual({});
  });
  it('the other pairs: face sizes, threshold against its cap and the open ceiling, volume against its ceiling', () => {
    expect(validate({ ...base, 'blink.minFaceWidth': 0.4, 'blink.maxFaceWidth': 0.4 })['blink.maxFaceWidth']).toBeDefined();
    expect(validate({ ...base, 'blink.threshold': 0.8, 'blink.maxThreshold': 0.7 })['blink.maxThreshold']).toBeDefined();
    expect(validate({ ...base, 'blink.openCeiling': 0.6 })['blink.openCeiling']).toBeDefined();
    expect(validate({ ...base, 'audio.masterVolume': 0.6, 'audio.maxVolume': 0.5 })['audio.masterVolume']).toBeDefined();
  });
});

describe('SettingsStore', () => {
  it('applies a change to the live settings IN PLACE (agents hold references to the sub-objects)', () => {
    const { live, store } = setup();
    const blinkRef = live.blink; const tiersRef = live.difficulty.tiers; const tier1 = tiersRef[1];
    expect(store.apply({ 'blink.lossBudgetMs': 8000, 'difficulty.UNEASY': 10_000, 'horror.maxFlashesPerSecond': 2 })).toEqual({ ok: true });
    expect(live.blink).toBe(blinkRef);
    expect(live.blink.lossBudgetMs).toBe(8000);
    expect(live.difficulty.tiers).toBe(tiersRef);
    expect(tiersRef[1]).toBe(tier1);
    expect(tier1!.fromMs).toBe(10_000);
    expect(live.horror.maxFlashesPerSecond).toBe(2);
  });
  it('a change that is not valid changes nothing at all, and says why', () => {
    const { live, store, storage } = setup();
    const r = store.apply({ 'blink.lossBudgetMs': 8000, 'blink.minFrames': 99 });
    expect(r).toMatchObject({ ok: false, reason: 'invalid' });
    expect((r as { errors: Record<string, string> }).errors['blink.minFrames']).toBeDefined();
    expect(live.blink.lossBudgetMs).toBe(5000);
    expect(storage.get(KEY)).toBeNull();
  });
  it('is refused while a run is in progress', () => {
    let running = true;
    const { live, store } = setup(() => !running);
    expect(store.apply({ 'blink.lossBudgetMs': 8000 })).toEqual({ ok: false, reason: 'run_active' });
    expect(live.blink.lossBudgetMs).toBe(5000);
    expect(store.resetAll()).toEqual({ ok: false, reason: 'run_active' });
    running = false;
    expect(store.apply({ 'blink.lossBudgetMs': 8000 })).toEqual({ ok: true });
  });
  it('saves only the values that differ from the factory, and nothing when all are back to factory', () => {
    const { storage, store } = setup();
    store.apply({ 'blink.lossBudgetMs': 8000 });
    expect(JSON.parse(storage.get(KEY)!)).toEqual({ v: 1, values: { 'blink.lossBudgetMs': 8000 } });
    expect(store.modified()).toEqual(['blink.lossBudgetMs']);
    store.apply({ 'blink.lossBudgetMs': 5000 });
    expect(storage.get(KEY)).toBeNull();
    expect(store.modified()).toEqual([]);
  });
  it('load() brings saved values back at the next start', () => {
    const a = setup();
    a.store.apply({ 'blink.lossBudgetMs': 8000, 'difficulty.CRITICAL': 90_000, 'audio.maxVolume': 0.6, 'audio.masterVolume': 0.4 });
    const live2 = factorySettings();
    const b = new SettingsStore(live2, a.storage);
    expect(b.load()).toEqual({ applied: 4, problem: null });
    expect(live2.blink.lossBudgetMs).toBe(8000);
    expect(live2.difficulty.tiers[3]!.fromMs).toBe(90_000);
    expect(live2.audio).toMatchObject({ masterVolume: 0.4, maxVolume: 0.6 });
  });
  it('load() ignores a damaged file, an unknown version, and out-of-range values, and keeps the factory settings', () => {
    for (const raw of ['{not json', '{"v":7,"values":{}}', '{"v":1,"values":{"blink.minFrames":99}}', '{"v":1,"values":{"difficulty.UNEASY":100000}}', 'null']) {
      const { live, storage, store } = setup();
      storage.set(KEY, raw);
      const r = store.load();
      expect(r.applied).toBe(0);
      expect(live).toEqual(factorySettings());
    }
  });
  it('load() skips ids it does not know (a file from a newer version) but applies the rest', () => {
    const { live, storage, store } = setup();
    storage.set(KEY, JSON.stringify({ v: 1, values: { 'blink.lossBudgetMs': 7000, 'future.thing': 1, 'blink.minFrames': 'x' } }));
    expect(store.load().applied).toBe(1);
    expect(live.blink.lossBudgetMs).toBe(7000);
  });
  it('load() never changes the PIN or testing mode, even if the file asks', () => {
    const { live, storage, store } = setup();
    storage.set(KEY, JSON.stringify({ v: 1, values: { 'admin.pin': 9999, 'admin.testingMode': 1 } }));
    store.load();
    expect(live.admin).toEqual({ pin: '1234', testingMode: false });
  });
  it('resetAll() restores the factory values and clears the saved file', () => {
    const { live, storage, store } = setup();
    store.apply({ 'blink.lossBudgetMs': 8000, 'difficulty.UNEASY': 20_000 });
    expect(store.resetAll()).toEqual({ ok: true });
    expect(live).toEqual(factorySettings());
    expect(storage.get(KEY)).toBeNull();
  });
  it('tells subscribers when something changed, and its snapshot changes with it', () => {
    const { store } = setup();
    let n = 0; store.subscribe(() => n++);
    const v0 = store.getSnapshot();
    store.apply({ 'blink.lossBudgetMs': 8000 });
    store.setTestingMode(true);
    expect(n).toBe(2);
    expect(store.getSnapshot()).not.toBe(v0);
  });
  it('testing mode is live but never saved', () => {
    const { live, storage, store } = setup();
    store.setTestingMode(true);
    expect(live.admin.testingMode).toBe(true);
    expect(store.testingMode).toBe(true);
    store.apply({ 'blink.lossBudgetMs': 8000 });
    expect(storage.get(KEY)).not.toContain('testing');
    const reloaded = factorySettings();
    new SettingsStore(reloaded, storage).load();
    expect(reloaded.admin.testingMode).toBe(false);
  });
});
