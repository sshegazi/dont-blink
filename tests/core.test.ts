import { describe, it, expect } from 'vitest';
import { EventBus } from '../src/core/eventBus';
import { FakeClock, Stopwatch } from '../src/core/clock';
import { StateMachine } from '../src/core/stateMachine';
import { threatForSurvival } from '../src/core/config';

describe('EventBus (agent communication)', () => {
  it('delivers typed payloads to subscribers and records history', () => {
    const bus = new EventBus(() => 0);
    const got: number[] = [];
    bus.on('EYES_OPEN', (p) => { got.push(p.left); });
    bus.emit('EYES_OPEN', { left: 0.1, right: 0.2, confidence: 1 });
    expect(got).toEqual([0.1]);
    expect(bus.getHistory()).toHaveLength(1);
  });
  it('unsubscribe stops delivery', () => {
    const bus = new EventBus(() => 0);
    let n = 0;
    const off = bus.on('FACE_DETECTED', () => n++);
    bus.emit('FACE_DETECTED', { confidence: 1 }); off();
    bus.emit('FACE_DETECTED', { confidence: 1 });
    expect(n).toBe(1);
  });
  it('isolates a throwing handler from other agents', () => {
    const bus = new EventBus(() => 0);
    const spy = console.error; console.error = () => {};
    let ok = false;
    bus.on('FACE_DETECTED', () => { throw new Error('boom'); });
    bus.on('FACE_DETECTED', () => { ok = true; });
    bus.emit('FACE_DETECTED', { confidence: 1 });
    console.error = spy;
    expect(ok).toBe(true);
  });
});

describe('Stopwatch (timer accuracy)', () => {
  it('measures elapsed time on the injected monotonic clock', () => {
    const c = new FakeClock(); const sw = new Stopwatch(c);
    sw.start(); c.advance(1234.5);
    expect(sw.elapsed()).toBe(1234.5);
  });
  it('freezes on stop', () => {
    const c = new FakeClock(); const sw = new Stopwatch(c);
    sw.start(); c.advance(500); sw.stop(); c.advance(9999);
    expect(sw.elapsed()).toBe(500); expect(sw.running).toBe(false);
  });
});

describe('StateMachine (game state transitions)', () => {
  it('follows the full legal flow', () => {
    const sm = new StateMachine();
    for (const p of ['REGISTRATION','CALIBRATION','COUNTDOWN','ACTIVE','ELIMINATED','RESULT'] as const)
      expect(sm.transition(p)).toBe(true);
    expect(sm.phase).toBe('RESULT');
  });
  it('rejects illegal jumps', () => {
    const sm = new StateMachine();
    expect(sm.transition('ACTIVE')).toBe(false);
    expect(sm.phase).toBe('WELCOME');
  });
  it('cannot leave ELIMINATED except to RESULT', () => {
    const sm = new StateMachine();
    ['REGISTRATION','CALIBRATION','COUNTDOWN','ACTIVE','ELIMINATED'].forEach(p => sm.transition(p as any));
    expect(sm.transition('ACTIVE')).toBe(false);
    expect(sm.transition('REGISTRATION')).toBe(false);
    expect(sm.transition('RESULT')).toBe(true);
  });
});

describe('threat tiers', () => {
  it('maps survival time to configured tiers', () => {
    expect(threatForSurvival(0)).toBe('CALM');
    expect(threatForSurvival(20_000)).toBe('UNEASY');
    expect(threatForSurvival(45_000)).toBe('DANGER');
    expect(threatForSurvival(100_000)).toBe('CRITICAL');
  });
});
