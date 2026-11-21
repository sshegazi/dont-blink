import { describe, it, expect } from 'vitest';
import { GameStore } from '../src/core/gameStore';
import { EventBus } from '../src/core/eventBus';
import { FakeClock } from '../src/core/clock';
import { formatTime } from '../src/ui/format';

const make = () => {
  const clock = new FakeClock();
  const store = new GameStore(new EventBus(() => 0), clock);
  return { clock, store };
};
const toActive = (s: GameStore) => {
  (['REGISTRATION', 'CALIBRATION', 'COUNTDOWN'] as const).forEach((p) => s.go(p));
  return s.startRun();
};

describe('GameStore (navigation state)', () => {
  it('starts on the welcome screen with no participant', () => {
    const { store } = make();
    expect(store.getSnapshot()).toMatchObject({ phase: 'WELCOME', participant: '', survivalMs: 0 });
  });
  it('applies a legal transition and announces PHASE_CHANGED on the bus', () => {
    const bus = new EventBus(() => 0);
    const seen: string[] = [];
    bus.on('PHASE_CHANGED', (p) => seen.push(`${p.from}->${p.to}`));
    const s = new GameStore(bus);
    expect(s.go('REGISTRATION')).toBe(true);
    expect(seen).toEqual(['WELCOME->REGISTRATION']);
  });
  it('rejects an illegal transition and keeps the same snapshot object', () => {
    const { store } = make();
    const before = store.getSnapshot();
    expect(store.go('ACTIVE')).toBe(false);
    expect(store.getSnapshot()).toBe(before);
  });
  it('notifies subscribers until they unsubscribe', () => {
    const { store } = make();
    let calls = 0;
    const off = store.subscribe(() => calls++);
    store.go('REGISTRATION');
    off();
    store.go('CALIBRATION');
    expect(calls).toBe(1);
  });
  it('trims the participant name', () => {
    const { store } = make();
    store.setParticipant('  Sara  ');
    expect(store.getSnapshot().participant).toBe('Sara');
  });
});

describe('GameStore (run lifecycle)', () => {
  it('only starts a run from the countdown', () => {
    const { store } = make();
    expect(store.startRun()).toBe(false);
    expect(toActive(store)).toBe(true);
  });
  it('measures survival time on the injected monotonic clock', () => {
    const { clock, store } = make();
    toActive(store);
    clock.advance(1234);
    expect(store.elapsedMs()).toBe(1234);
  });
  it('eliminate freezes the exact time and moves to ELIMINATED', () => {
    const { clock, store } = make();
    toActive(store);
    clock.advance(5000);
    expect(store.eliminate()).toBe(true);
    clock.advance(9999);
    expect(store.getSnapshot()).toMatchObject({ phase: 'ELIMINATED', survivalMs: 5000 });
  });
  it('cannot eliminate outside an active run', () => {
    const { store } = make();
    expect(store.eliminate()).toBe(false);
  });
  it('nextParticipant resets name and time for a clean session', () => {
    const { clock, store } = make();
    store.setParticipant('Sara');
    toActive(store);
    clock.advance(3000);
    store.eliminate();
    store.go('RESULT');
    expect(store.nextParticipant()).toBe(true);
    expect(store.getSnapshot()).toMatchObject({ phase: 'REGISTRATION', participant: '', survivalMs: 0 });
    expect(store.elapsedMs()).toBe(0);
  });
  it('clamps volume to the safe maximum', () => {
    const { store } = make();
    store.setVolume(5);
    expect(store.getSnapshot().volume).toBe(0.8);
    store.setVolume(-1);
    expect(store.getSnapshot().volume).toBe(0);
  });
});

describe('formatTime', () => {
  it('formats minutes, seconds and hundredths', () => {
    expect(formatTime(0)).toBe('00:00.00');
    expect(formatTime(83450)).toBe('01:23.45');
  });
});
