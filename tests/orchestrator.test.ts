import { describe, it, expect } from 'vitest';
import { GameStore } from '../src/core/gameStore';
import { EventBus } from '../src/core/eventBus';
import { FakeClock } from '../src/core/clock';
import { Orchestrator } from '../src/orchestrator/orchestrator';
import { describeCameraError } from '../src/agents/vision/visionAgent';

function setup(lossBudgetMs = 5000) {
  const clock = new FakeClock();
  const game = new GameStore(new EventBus(() => 0), clock);
  const calls: string[] = [];
  const vision = { arm: () => calls.push('arm'), disarm: () => calls.push('disarm'), stop: () => calls.push('stop') };
  const orch = new Orchestrator(game, vision, clock, lossBudgetMs, false);
  const toActive = () => {
    (['REGISTRATION', 'CALIBRATION', 'COUNTDOWN'] as const).forEach((p) => game.go(p));
    game.startRun();
  };
  return { clock, game, calls, orch, toActive };
}
const blink = (g: GameStore) => g.bus.emit('BLINK_CONFIRMED', { atMs: 0, left: 0.9, right: 0.9 });
const lost = (g: GameStore) => g.bus.emit('TRACKING_LOST', { reason: 'no_face' });
const found = (g: GameStore) => g.bus.emit('FACE_DETECTED', { confidence: 1 });

describe('Orchestrator: first-blink termination (fast path)', () => {
  it('ends the run immediately on a confirmed blink and freezes the exact time', () => {
    const { clock, game, toActive } = setup();
    toActive();
    clock.advance(7000);
    blink(game);
    clock.advance(5000);
    expect(game.getSnapshot()).toMatchObject({ phase: 'ELIMINATED', survivalMs: 7000 });
  });
  it('ignores a blink that arrives outside a run (e.g. during calibration)', () => {
    const { game } = setup();
    game.go('REGISTRATION'); game.go('CALIBRATION');
    blink(game);
    expect(game.getSnapshot().phase).toBe('CALIBRATION');
  });
  it('arms the Vision Agent when the run starts and stops the camera when it ends', () => {
    const { game, calls, toActive } = setup();
    toActive();
    expect(calls).toContain('arm');
    blink(game);
    expect(calls).toContain('disarm');
    expect(calls).toContain('stop');
  });
});

describe('Orchestrator: tracking loss', () => {
  it('is never a blink: the run keeps going and the timer freezes', () => {
    const { clock, game, toActive } = setup();
    toActive();
    clock.advance(3000);
    lost(game);
    clock.advance(2000);
    expect(game.getSnapshot()).toMatchObject({ phase: 'ACTIVE', paused: true });
    expect(game.elapsedMs()).toBe(3000);
  });
  it('resumes the timer when the face returns', () => {
    const { clock, game, toActive } = setup();
    toActive();
    clock.advance(3000); lost(game); clock.advance(2000); found(game); clock.advance(1000);
    expect(game.getSnapshot().paused).toBe(false);
    expect(game.elapsedMs()).toBe(4000);
  });
  it('voids the run (no score) when total loss exceeds the budget', () => {
    const { clock, game, toActive, orch } = setup(5000);
    toActive();
    lost(game); clock.advance(5100); orch.tick();
    const s = game.getSnapshot();
    expect(s.phase).toBe('REGISTRATION');
    expect(s.survivalMs).toBe(0);
    expect(s.notice).toMatch(/did not count/);
  });
  it('adds up several short losses against the same budget', () => {
    const { clock, game, toActive, orch } = setup(5000);
    toActive();
    lost(game); clock.advance(3000); found(game);
    clock.advance(1000);
    lost(game); clock.advance(2100); orch.tick();
    expect(game.getSnapshot().phase).toBe('REGISTRATION');
  });
  it('does not void while still under budget', () => {
    const { clock, game, toActive, orch } = setup(5000);
    toActive();
    lost(game); clock.advance(4000); orch.tick();
    expect(game.getSnapshot().phase).toBe('ACTIVE');
  });
});

describe('Stopwatch pause (via GameStore)', () => {
  it('pausing outside a run does nothing', () => {
    const { game } = setup();
    game.setPaused(true);
    expect(game.getSnapshot().paused).toBe(false);
  });
});

describe('Camera failure handling', () => {
  it('explains a denied permission', () => {
    expect(describeCameraError(new DOMException('x', 'NotAllowedError'))).toMatch(/permission was denied/);
  });
  it('explains a missing camera', () => {
    expect(describeCameraError(new DOMException('x', 'NotFoundError'))).toMatch(/No camera/);
  });
  it('explains a busy camera', () => {
    expect(describeCameraError(new DOMException('x', 'NotReadableError'))).toMatch(/busy/);
  });
  it('has a generic fallback', () => {
    expect(describeCameraError(new Error('weird'))).toMatch(/could not be started/);
  });
});
