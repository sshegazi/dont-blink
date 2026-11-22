import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, it, expect, afterEach } from 'vitest';
import { EventBus, type BusRecord } from '../src/core/eventBus';
import { FakeClock } from '../src/core/clock';
import { GameStore } from '../src/core/gameStore';
import { DEFAULT_SETTINGS, factorySettings, HARD_MAX_FLASHES_PER_SECOND } from '../src/core/config';
import { Orchestrator } from '../src/orchestrator/orchestrator';
import { KnowledgeAgent } from '../src/agents/knowledge/knowledgeAgent';
import { HorrorAgent } from '../src/agents/horror/horrorAgent';
import { ManualScheduler } from '../src/agents/horror/scheduler';
import { FlashLimiter } from '../src/agents/horror/flashLimiter';
import { HORROR_SCRIPTS, type Cue } from '../src/agents/horror/horrorLibrary';
import { NullAudio } from '../src/agents/horror/audio';
import { PerformanceAgent } from '../src/agents/performance/performanceAgent';
import { IndexedDBResultStore, MemoryResultStore } from '../src/agents/performance/resultStore';
import type { StoredResult } from '../src/agents/performance/stats';

/** Settings are shared module state: every test that changes them puts the factory values back. */
function restoreSettings() {
  const f = factorySettings();
  Object.assign(DEFAULT_SETTINGS.blink, f.blink);
  Object.assign(DEFAULT_SETTINGS.horror, f.horror);
  Object.assign(DEFAULT_SETTINGS.audio, f.audio);
  Object.assign(DEFAULT_SETTINGS.admin, f.admin);
  DEFAULT_SETTINGS.difficulty.tiers.forEach((t, i) => { t.fromMs = f.difficulty.tiers[i]!.fromMs; });
}
afterEach(restoreSettings);

const R = (sessionId: string, name: string, survivalMs: number, timestamp = 1): StoredResult => ({ sessionId, name, survivalMs, timestamp });

describe('Flash limiter hard cap (CLAUDE.md rule 6)', () => {
  it('never allows more than 3 flashes a second, whatever it is told', () => {
    for (const asked of [4, 10, 1e9, Infinity]) {
      const l = new FlashLimiter(asked);
      expect(l.max).toBe(HARD_MAX_FLASHES_PER_SECOND);
      const allowed = [0, 1, 2, 3, 4, 5].filter((t) => l.tryFlash(t));
      expect(allowed).toHaveLength(3);
    }
  });
  it('setMax is capped too, and nonsense becomes 0 (no flashes)', () => {
    const l = new FlashLimiter(1);
    l.setMax(99); expect(l.max).toBe(3);
    l.setMax(NaN); expect(l.max).toBe(0);
    l.setMax(-2); expect(l.max).toBe(0);
    l.setMax(2.9); expect(l.max).toBe(2);
  });
  it('the Horror Agent follows a lowered limit while it runs (Admin Mode changes the shared settings object)', () => {
    const original = HORROR_SCRIPTS.whisper;
    const flashCues: Cue[] = [0, 100, 200].map((atMs) => ({ kind: 'visual', effect: 'flash', atMs, durationMs: 50, flash: true }));
    (HORROR_SCRIPTS as Record<string, unknown>).whisper = { cues: flashCues };
    try {
      const run = (limit: number, change?: number) => {
        const sched = new ManualScheduler(); const clock = new FakeClock(); const bus = new EventBus(() => clock.now());
        const settings = { intensityScale: 1, maxFlashesPerSecond: limit };
        const agent = new HorrorAgent(bus, { survivalMs: () => 0, audio: new NullAudio(), scheduler: sched, clock, effects: () => ({ reduced: false }), settings });
        bus.emit('PHASE_CHANGED', { from: 'COUNTDOWN', to: 'ACTIVE' });
        if (change !== undefined) settings.maxFlashesPerSecond = change; // the operator lowers it after start-up
        bus.emit('HORROR_EVENT_SELECTED', { eventId: 'whisper', reason: 'test' });
        for (let i = 0; i < 40; i++) { clock.advance(10); sched.advance(10); }
        return agent.getSnapshot().flashes;
      };
      expect(run(3)).toEqual({ shown: 3, softened: 0 });
      expect(run(3, 1)).toEqual({ shown: 1, softened: 2 });
      expect(run(3, 0)).toEqual({ shown: 0, softened: 3 });
    } finally {
      (HORROR_SCRIPTS as Record<string, unknown>).whisper = original;
    }
  });
});

function orchSetup(opts: { testing?: () => boolean; lossBudgetMs?: number } = {}) {
  const clock = new FakeClock();
  const game = new GameStore(new EventBus(() => clock.now()), clock);
  const calls: string[] = [];
  const vision = { arm: () => calls.push('arm'), disarm: () => calls.push('disarm'), stop: () => calls.push('stop') };
  let n = 0;
  const orch = new Orchestrator(game, vision, clock, opts.lossBudgetMs, false, { newSessionId: () => `S${++n}`, testing: opts.testing });
  const events: BusRecord[] = [];
  game.bus.onAny((r) => events.push(r));
  const toActive = (name = 'Ada') => {
    game.go('REGISTRATION'); game.setParticipant(name); game.go('CALIBRATION'); game.go('COUNTDOWN'); game.startRun();
  };
  const live = (ms: number) => {
    for (let t = 0; t < ms; t += 100) { clock.advance(100); game.bus.emit('EYES_OPEN', { left: 0.1, right: 0.1, confidence: 1 }); if ((t + 100) % 200 === 0) orch.tick(); }
  };
  const terminated = () => events.filter((e) => e.name === 'EXPERIMENT_TERMINATED').map((e) => e.payload);
  return { clock, game, orch, calls, events, toActive, live, terminated };
}

describe('Orchestrator: operator cancel (adminReset)', () => {
  it('ends a run in progress with no score: cause admin_reset, camera off, back to registration with a message', () => {
    const s = orchSetup(); s.toActive(); s.live(7000);
    expect(s.orch.adminReset()).toBe(true);
    expect(s.game.getSnapshot()).toMatchObject({ phase: 'REGISTRATION', survivalMs: 0, participant: '' });
    expect(s.game.getSnapshot().notice).toMatch(/operator cancelled/);
    expect(s.terminated()).toEqual([{ sessionId: 'S1', survivalMs: 7000, cause: 'admin_reset' }]);
    expect(s.calls.at(-1)).not.toBe('arm');
    expect(s.calls).toContain('disarm');
    expect(s.orch.getSnapshot().lastReport).toMatchObject({ cause: 'admin_reset', counts: false, survivalMs: 7000 });
    expect(s.orch.getSnapshot().session).toBeNull();
  });
  it('a cancel leaves nothing behind: the next run starts clean and a blink in it is scored as a blink', () => {
    const s = orchSetup(); s.toActive(); s.live(3000);
    s.orch.adminReset();
    s.toActive('Bo'); s.live(4000);
    s.game.bus.emit('BLINK_CONFIRMED', { atMs: 0, left: 0.9, right: 0.9 });
    expect(s.game.getSnapshot()).toMatchObject({ phase: 'ELIMINATED', survivalMs: 4000 });
    expect(s.terminated()).toEqual([
      { sessionId: 'S1', survivalMs: 3000, cause: 'admin_reset' },
      { sessionId: 'S2', survivalMs: 4000, cause: 'blink' },
    ]);
  });
  it('a tracking void after a cancel is still reported as a void, not as a second cancel', () => {
    const s = orchSetup(); s.toActive(); s.orch.adminReset();
    s.toActive(); s.live(1000);
    s.game.bus.emit('TRACKING_LOST', { reason: 'no_face' });
    for (let i = 0; i < 30; i++) { s.clock.advance(250); s.orch.tick(); }
    expect(s.terminated().map((t) => (t as { cause: string }).cause)).toEqual(['admin_reset', 'tracking_void']);
  });
  it('from sign-up, calibration, countdown and result it goes back to the start screen with a clean slate', () => {
    for (const to of ['REGISTRATION', 'CALIBRATION', 'COUNTDOWN'] as const) {
      const s = orchSetup();
      s.game.go('REGISTRATION'); s.game.setParticipant('Ada');
      if (to !== 'REGISTRATION') s.game.go('CALIBRATION');
      if (to === 'COUNTDOWN') s.game.go('COUNTDOWN');
      expect(s.orch.adminReset()).toBe(true);
      expect(s.game.getSnapshot()).toMatchObject({ phase: 'WELCOME', participant: '' });
      expect(s.calls).toContain('stop');
    }
    const s = orchSetup(); s.toActive('Ada'); s.live(2000);
    s.game.bus.emit('BLINK_CONFIRMED', { atMs: 0, left: 0.9, right: 0.9 });
    s.game.go('RESULT');
    expect(s.orch.adminReset()).toBe(true);
    expect(s.game.getSnapshot()).toMatchObject({ phase: 'WELCOME', participant: '', survivalMs: 0 });
  });
  it('does nothing on the start screen or while the elimination screen plays (the run is already over)', () => {
    const s = orchSetup();
    expect(s.orch.adminReset()).toBe(false);
    s.toActive(); s.live(2000);
    s.game.bus.emit('BLINK_CONFIRMED', { atMs: 0, left: 0.9, right: 0.9 });
    expect(s.orch.adminReset()).toBe(false);
    expect(s.game.getSnapshot().phase).toBe('ELIMINATED');
  });
});

describe('Orchestrator: live loss budget and testing flag', () => {
  const lostFor = (s: ReturnType<typeof orchSetup>, ms: number) => {
    s.toActive(); s.live(1000);
    s.game.bus.emit('TRACKING_LOST', { reason: 'no_face' });
    for (let t = 0; t < ms; t += 250) { s.clock.advance(250); s.orch.tick(); }
    return s.game.getSnapshot().phase;
  };
  it('reads the loss budget from the live settings, so a change in Admin Mode applies', () => {
    expect(lostFor(orchSetup(), 6000)).toBe('REGISTRATION'); // 5 s factory budget: voided
    DEFAULT_SETTINGS.blink.lossBudgetMs = 9000;
    expect(lostFor(orchSetup(), 6000)).toBe('ACTIVE');       // 9 s: still waiting
    expect(lostFor(orchSetup(), 10_000)).toBe('REGISTRATION');
  });
  it('a fixed budget passed in (as the older tests do) still wins over the settings', () => {
    DEFAULT_SETTINGS.blink.lossBudgetMs = 9000;
    expect(lostFor(orchSetup({ lossBudgetMs: 2000 }), 3000)).toBe('REGISTRATION');
  });
  it('testing mode: the run ends exactly as before (same fast path), but the report does not count', () => {
    let testing = true;
    const s = orchSetup({ testing: () => testing }); s.toActive(); s.live(5000);
    s.game.bus.emit('BLINK_CONFIRMED', { atMs: 0, left: 0.9, right: 0.9 });
    expect(s.game.getSnapshot()).toMatchObject({ phase: 'ELIMINATED', survivalMs: 5000 });
    expect(s.orch.getSnapshot().lastReport).toMatchObject({ cause: 'blink', counts: false });
    testing = false;
    s.game.go('RESULT'); s.game.nextParticipant();
    s.game.setParticipant('Bo'); s.game.go('CALIBRATION'); s.game.go('COUNTDOWN'); s.game.startRun(); s.live(2000);
    s.game.bus.emit('BLINK_CONFIRMED', { atMs: 0, left: 0.9, right: 0.9 });
    expect(s.orch.getSnapshot().lastReport).toMatchObject({ cause: 'blink', counts: true, participant: 'Bo' });
  });
});

describe('Knowledge Agent: difficulty tiers changed by the operator', () => {
  function kb(phase: 'WELCOME' | 'ACTIVE') {
    const clock = new FakeClock(); const bus = new EventBus(() => 0); let survival = 0;
    const agent = new KnowledgeAgent(bus, () => survival, phase, clock);
    return { agent, threatAt: (ms: number) => { survival = ms; agent.tick(); return agent.getSnapshot().threat; } };
  }
  it('the new tier boundaries take effect after reloadRules()', () => {
    const k = kb('WELCOME');
    DEFAULT_SETTINGS.difficulty.tiers[1]!.fromMs = 12_000;
    DEFAULT_SETTINGS.difficulty.tiers[2]!.fromMs = 20_000;
    expect(k.agent.reloadRules()).toBe(true);
    expect([0, 11_999, 12_000, 19_999, 20_000, 34_999, 35_000].map(k.threatAt)).toEqual(['CALM', 'CALM', 'UNEASY', 'UNEASY', 'DANGER', 'DANGER', 'CRITICAL']);
  });
  it('without a reload the old boundaries stay (which is why Admin Mode triggers one)', () => {
    const k = kb('WELCOME');
    DEFAULT_SETTINGS.difficulty.tiers[1]!.fromMs = 12_000;
    expect(k.threatAt(8500)).toBe('UNEASY'); // still the old 6 s boundary
  });
  it('is refused during a run, so a run never changes its rules half way', () => {
    const k = kb('ACTIVE');
    DEFAULT_SETTINGS.difficulty.tiers[1]!.fromMs = 12_000;
    expect(k.agent.reloadRules()).toBe(false);
    expect(k.threatAt(8500)).toBe('UNEASY'); // the run keeps the rules it started with
  });
});

describe('Game store: returnToWelcome', () => {
  it('works from sign-up, calibration, countdown and result; refuses during a run, elimination and on the start screen', () => {
    const g = new GameStore();
    expect(g.returnToWelcome()).toBe(false);
    g.go('REGISTRATION'); g.setParticipant('Ada'); g.go('CALIBRATION'); g.go('COUNTDOWN');
    expect(g.returnToWelcome()).toBe(true);
    expect(g.getSnapshot()).toMatchObject({ phase: 'WELCOME', participant: '' });
    g.go('REGISTRATION'); g.go('CALIBRATION'); g.go('COUNTDOWN'); g.startRun();
    expect(g.returnToWelcome()).toBe(false);
    g.eliminate();
    expect(g.returnToWelcome()).toBe(false);
  });
});

describe('Performance Agent: Admin Mode operations', () => {
  function perf(store = new MemoryResultStore(), shouldRecord = () => true) {
    const bus = new EventBus(() => 0); let t = 1000;
    const agent = new PerformanceAgent(bus, store, () => ++t, shouldRecord);
    const run = async (id: string, name: string, ms: number) => {
      bus.emit('EXPERIMENT_STARTED', { sessionId: id, participant: name, startedAtMs: 0 });
      bus.emit('EXPERIMENT_TERMINATED', { sessionId: id, survivalMs: ms, cause: 'blink' });
      await agent.settled();
    };
    return { bus, agent, store, run };
  }
  it('testing mode: the run is played but not stored, not on the board, and the snapshot says it was a test', async () => {
    let record = false;
    const p = perf(undefined, () => record);
    await p.run('s1', 'Tester', 9000);
    expect(p.agent.getSnapshot()).toMatchObject({ testRun: true, last: null, all: [], board: [] });
    expect(await p.store.all()).toEqual([]);
    record = true;
    await p.run('s2', 'Ada', 5000);
    expect(p.agent.getSnapshot()).toMatchObject({ testRun: false });
    expect(await p.store.all()).toHaveLength(1);
  });
  it('the test flag clears when the next run starts', async () => {
    const p = perf(undefined, () => false);
    await p.run('s1', 'T', 1000);
    p.bus.emit('EXPERIMENT_STARTED', { sessionId: 's2', participant: 'T', startedAtMs: 0 });
    expect(p.agent.getSnapshot().testRun).toBe(false);
  });
  it('deletes one result from storage and from the board and the table', async () => {
    const p = perf();
    await p.run('s1', 'Ada', 9000); await p.run('s2', 'Bo', 5000);
    await p.agent.deleteResult('s1');
    expect((await p.store.all()).map((r) => r.sessionId)).toEqual(['s2']);
    expect(p.agent.getSnapshot().all.map((r) => r.sessionId)).toEqual(['s2']);
    expect(p.agent.getSnapshot().board.map((r) => r.name)).toEqual(['Bo']);
    await p.agent.deleteResult('nope'); // not an error
    expect(p.agent.getSnapshot().all).toHaveLength(1);
  });
  it('deleting the result that was just shown clears it from "last"', async () => {
    const p = perf();
    await p.run('s1', 'Ada', 9000);
    expect(p.agent.getSnapshot().last?.sessionId).toBe('s1');
    await p.agent.deleteResult('s1');
    expect(p.agent.getSnapshot().last).toBeNull();
  });
  it('clear-all empties storage and the snapshot', async () => {
    const p = perf();
    await p.run('s1', 'Ada', 9000); await p.run('s2', 'Bo', 5000);
    await p.agent.clearAll();
    expect(await p.store.all()).toEqual([]);
    expect(p.agent.getSnapshot()).toMatchObject({ all: [], board: [] });
  });
  it('import adds new results, skips session ids it already has, and importing twice changes nothing', async () => {
    const p = perf();
    await p.run('s1', 'Ada', 9000);
    const file = [R('s1', 'Ada', 9000), R('x1', 'Cy', 12_000), R('x2', 'Di', 3000)];
    expect(await p.agent.importResults(file)).toEqual({ added: 2, duplicates: 1 });
    expect(await p.agent.importResults(file)).toEqual({ added: 0, duplicates: 3 });
    expect(p.agent.getSnapshot().board.map((r) => r.name)).toEqual(['Cy', 'Ada', 'Di']);
    expect(await p.store.all()).toHaveLength(3);
  });
  it('import keeps only the four allowed fields even if given more', async () => {
    const p = perf();
    await p.agent.importResults([{ ...R('x1', 'Cy', 12_000), photo: 'data:image/png;base64,AAAA' } as StoredResult]);
    const stored = (await p.store.all())[0]!;
    expect(Object.keys(stored).sort()).toEqual(['name', 'sessionId', 'survivalMs', 'timestamp']);
    expect(Object.keys(p.agent.getSnapshot().all[0]!).sort()).toEqual(['name', 'sessionId', 'survivalMs', 'timestamp']);
  });
  it('IndexedDB store: delete removes exactly one row and survives a reopen', async () => {
    const factory = new IDBFactory();
    const a = new IndexedDBResultStore(factory, 'admin-test'); await a.ready();
    await a.put(R('s1', 'Ada', 1)); await a.put(R('s2', 'Bo', 2));
    await a.delete('s1'); await a.delete('missing');
    const b = new IndexedDBResultStore(factory, 'admin-test'); await b.ready();
    expect((await b.all()).map((r) => r.sessionId)).toEqual(['s2']);
  });
});
