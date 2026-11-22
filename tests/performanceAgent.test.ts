import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, it, expect } from 'vitest';
import { EventBus, type BusRecord } from '../src/core/eventBus';
import {
  leaderboard, assess, outlasting, nextToBeat, summarize, survivalCurve, survivalAt, participantKey,
  type StoredResult,
} from '../src/agents/performance/stats';
import { IndexedDBResultStore, MemoryResultStore, openResultStore, type ResultStore } from '../src/agents/performance/resultStore';
import { PerformanceAgent } from '../src/agents/performance/performanceAgent';

const R = (sessionId: string, name: string, survivalMs: number, timestamp = 0): StoredResult => ({ sessionId, name, survivalMs, timestamp });

describe('Statistics', () => {
  const data = [
    R('a1', 'Ada', 30_000, 1), R('a2', 'ada ', 45_000, 2), R('b1', 'Bo', 45_000, 3),
    R('c1', 'Cy', 10_000, 4), R('c2', 'Cy', 12_000, 5),
  ];
  it('participant names are matched case- and space-insensitively', () => {
    expect(participantKey('  ADA   Lovelace ')).toBe(participantKey('ada lovelace'));
  });
  it('leaderboard keeps the best attempt per participant, longest first; ties go to who set it first', () => {
    expect(leaderboard(data).map((r) => [r.rank, r.name, r.bestMs, r.attempts])).toEqual([
      [1, 'ada', 45_000, 2], [2, 'Bo', 45_000, 1], [3, 'Cy', 12_000, 2],
    ]);
  });
  it('assesses a run: rank, attempts, personal best against the previous best, percentile', () => {
    expect(assess(data, 'a2')).toEqual({ rank: 1, participants: 3, attempts: 2, personalBest: true, previousBestMs: 30_000, percentile: 3 / 4 }); // beats 30 s, 10 s, 12 s; ties Bo's 45 s
    expect(assess(data, 'a1')).toMatchObject({ personalBest: false, previousBestMs: 45_000 });
    expect(assess([R('x', 'X', 5000)], 'x')).toEqual({ rank: 1, participants: 1, attempts: 1, personalBest: true, previousBestMs: null, percentile: null });
  });
  it('equalling your previous best is not a new personal best', () => {
    expect(assess([R('1', 'A', 9000), R('2', 'A', 9000)], '2')?.personalBest).toBe(false);
  });
  it('live percentile: share of stored attempts shorter than the current time', () => {
    const t = [10, 20, 30, 40];
    expect([0, 10, 15, 41].map((ms) => outlasting(t, ms))).toEqual([0, 0, 0.25, 1]);
    expect(outlasting([], 5)).toBeNull();
  });
  it('next to beat is the closest best above you, never yourself', () => {
    const board = leaderboard(data);
    expect(nextToBeat(board, 11_000)?.name).toBe('Cy');
    expect(nextToBeat(board, 20_000)?.name).toBe('ada');
    expect(nextToBeat(board, 11_000, participantKey('Cy'))?.name).toBe('ada');
    expect(nextToBeat(board, 50_000)).toBeNull();
  });
  it('summary: runs, participants, median, best, mean', () => {
    expect(summarize(data)).toEqual({ runs: 5, participants: 3, medianMs: 30_000, bestMs: 45_000, meanMs: 28_400 });
    expect(summarize([]).medianMs).toBeNull();
  });
  it('survival curve: S(t) drops at each blink; tied times drop together', () => {
    const c = survivalCurve(data);
    expect(c).toEqual([{ t: 0, p: 1 }, { t: 10_000, p: 0.8 }, { t: 12_000, p: 0.6 }, { t: 30_000, p: 0.4 }, { t: 45_000, p: 0 }]);
    expect(survivalAt(c, 5000)).toBe(1);
    expect(survivalAt(c, 20_000)).toBe(0.6);
    expect(survivalAt(c, 99_000)).toBe(0);
  });
  it('S(t) equals the live "outlasting" complement (two views of the same model)', () => {
    const c = survivalCurve(data);
    const sorted = data.map((r) => r.survivalMs).sort((a, b) => a - b);
    for (const ms of [0, 10_001, 12_001, 30_001, 45_001]) {
      expect(survivalAt(c, ms)! + outlasting(sorted, ms)!).toBeCloseTo(1);
    }
  });
});

describe('IndexedDB result store', () => {
  it('persists across instances (a page reload) and overwrites by session id', async () => {
    const factory = new IDBFactory();
    const a = new IndexedDBResultStore(factory, 'test1');
    await a.put(R('s1', 'Ada', 1000, 5));
    await a.put(R('s1', 'Ada', 2000, 5));
    await a.put(R('s2', 'Bo', 3000, 6));
    const b = new IndexedDBResultStore(factory, 'test1');
    expect((await b.all()).sort((x, y) => x.survivalMs - y.survivalMs)).toEqual([R('s1', 'Ada', 2000, 5), R('s2', 'Bo', 3000, 6)]);
    await b.clear();
    expect(await a.all()).toEqual([]);
  });
  it('stores ONLY the four allowed fields, even if given more (rule 4)', async () => {
    const s = new IndexedDBResultStore(new IDBFactory(), 'test2');
    await s.put({ ...R('s1', '  Ada  ', 1234.6, 7), face: 'data:image/png;base64,...', email: 'x@y' } as StoredResult);
    expect(await s.all()).toEqual([{ sessionId: 's1', name: 'Ada', survivalMs: 1235, timestamp: 7 }]);
  });
  it('openResultStore uses IndexedDB when available', async () => {
    expect((await openResultStore()).kind).toBe('indexeddb');
  });
});

function setup(store: ResultStore | Promise<ResultStore> = new MemoryResultStore()) {
  const bus = new EventBus(() => 0);
  let now = 1_700_000_000_000;
  const agent = new PerformanceAgent(bus, store, () => now++);
  const events: BusRecord[] = [];
  bus.onAny((r) => events.push(r));
  const run = async (sessionId: string, participant: string, survivalMs: number, cause: 'blink' | 'tracking_void' = 'blink') => {
    bus.emit('EXPERIMENT_STARTED', { sessionId, participant, startedAtMs: 0 });
    bus.emit('EXPERIMENT_TERMINATED', { sessionId, survivalMs, cause });
    await agent.settled();
  };
  return { bus, agent, events, run };
}

describe('Performance Agent', () => {
  it('saves a blink-ended run and announces RESULT_SAVED with rank and personal best', async () => {
    const s = setup();
    await s.run('s1', 'Ada', 20_000);
    expect(s.events.find((e) => e.name === 'RESULT_SAVED')?.payload).toEqual({ sessionId: 's1', participant: 'Ada', survivalMs: 20_000, rank: 1, personalBest: true });
    expect(s.agent.getSnapshot().last).toMatchObject({ name: 'Ada', rank: 1, participants: 1, attempts: 1, previousBestMs: null });
  });
  it('never stores a voided run', async () => {
    const s = setup();
    await s.run('s1', 'Ada', 20_000, 'tracking_void');
    expect(s.events.map((e) => e.name)).not.toContain('RESULT_SAVED');
    expect(s.agent.getSnapshot().summary.runs).toBe(0);
  });
  it('tracks personal bests across attempts and keeps only the best on the board', async () => {
    const s = setup();
    await s.run('s1', 'Ada', 20_000);
    await s.run('s2', 'Bo', 25_000);
    await s.run('s3', 'ada', 18_000);
    expect(s.agent.getSnapshot().last).toMatchObject({ personalBest: false, previousBestMs: 20_000, rank: 2, attempts: 2 });
    await s.run('s4', 'Ada', 31_000);
    expect(s.agent.getSnapshot().last).toMatchObject({ personalBest: true, previousBestMs: 20_000, rank: 1, attempts: 3, percentile: 1 });
    expect(s.agent.getSnapshot().board.map((r) => [r.name, r.bestMs])).toEqual([['Ada', 31_000], ['Bo', 25_000]]);
  });
  it('loads earlier results on start (the leaderboard survives a reload)', async () => {
    const store = new MemoryResultStore();
    await store.put(R('old', 'Cy', 40_000, 1));
    const s = setup(store);
    await s.agent.settled();
    expect(s.agent.getSnapshot()).toMatchObject({ ready: true, storage: 'memory' });
    await s.run('s1', 'Ada', 20_000);
    expect(s.agent.getSnapshot().last?.rank).toBe(2);
  });
  it('a run that ends before storage has loaded is still saved, after the load', async () => {
    let release!: (s: ResultStore) => void;
    const slow = new Promise<ResultStore>((r) => { release = r; });
    const s = setup(slow);
    s.bus.emit('EXPERIMENT_STARTED', { sessionId: 's1', participant: 'Ada', startedAtMs: 0 });
    s.bus.emit('EXPERIMENT_TERMINATED', { sessionId: 's1', survivalMs: 9000, cause: 'blink' });
    expect(s.agent.getSnapshot().saving).toBe(true);
    const store = new MemoryResultStore();
    await store.put(R('old', 'Bo', 12_000, 1));
    release(store);
    await s.agent.settled();
    expect(await store.all()).toHaveLength(2);
    expect(s.agent.getSnapshot().last?.rank).toBe(2);
  });
  it('if saving fails the player still gets a result, and the error is visible', async () => {
    const broken: ResultStore = { kind: 'indexeddb', all: async () => [], put: async () => { throw new Error('disk full'); }, delete: async () => {}, clear: async () => {} };
    const s = setup(broken);
    await s.run('s1', 'Ada', 9000);
    expect(s.agent.getSnapshot().last?.rank).toBe(1);
    expect(s.agent.getSnapshot().error).toMatch(/disk full/);
  });
  it('an empty name is stored as Anonymous', async () => {
    const s = setup();
    await s.run('s1', '   ', 5000);
    expect(s.agent.getSnapshot().board[0]?.name).toBe('Anonymous');
  });
  it('clearAll empties storage and the board (for Admin Mode)', async () => {
    const store = new MemoryResultStore();
    const s = setup(store);
    await s.run('s1', 'Ada', 5000);
    await s.agent.clearAll();
    expect(await store.all()).toEqual([]);
    expect(s.agent.getSnapshot().board).toEqual([]);
  });
});
