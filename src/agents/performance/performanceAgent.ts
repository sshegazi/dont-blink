import type { EventBus } from '../../core/eventBus';
import type { ResultStore } from './resultStore';
import {
  assess, leaderboard, participantKey, summarize, survivalCurve,
  type BoardRow, type RunAssessment, type StoredResult, type Summary,
} from './stats';

export interface SavedResult extends RunAssessment {
  sessionId: string;
  name: string;
  survivalMs: number;
}

export interface PerformanceSnapshot {
  ready: boolean;
  storage: 'indexeddb' | 'memory' | 'loading';
  error: string;
  board: BoardRow[];
  summary: Summary;
  /** Every stored survival time, ascending: for live "outlasting X%" without re-sorting each frame. */
  sortedTimes: number[];
  curve: { t: number; p: number }[];
  /** The result of the run that just ended (null while saving, or if the run did not count). */
  last: SavedResult | null;
  saving: boolean;
}

/**
 * Performance Agent: the system's memory of every subject, and its model of how long subjects last.
 *
 * Percepts: EXPERIMENT_STARTED (who is playing), EXPERIMENT_TERMINATED (how it ended, how long).
 * Actions:  stores the result (only name, time, timestamp, session id), RESULT_SAVED on the bus,
 *           and a snapshot: leaderboard (best attempt per participant), rank, personal best,
 *           percentile, and the empirical survival curve S(t) used as the player-performance model.
 *
 * Only runs ended by a blink count. A voided run (tracking lost too long) is never stored.
 * Storage is asynchronous; the bus is not blocked, and the blink fast path never waits for it.
 */
export class PerformanceAgent {
  private results: StoredResult[] = [];
  private names = new Map<string, string>();
  private store: ResultStore | null = null;
  private queue: Promise<void>;
  private listeners = new Set<() => void>();
  private snap!: PerformanceSnapshot;
  private state = { ready: false, error: '', last: null as SavedResult | null, saving: false };

  constructor(
    private bus: EventBus,
    store: ResultStore | Promise<ResultStore>,
    private wallClock: () => number = () => Date.now(),
  ) {
    this.recompute();
    this.queue = Promise.resolve(store)
      .then(async (s) => {
        this.store = s;
        this.results = await s.all();
        this.state.ready = true;
      })
      .catch((e: unknown) => { this.state.error = `Could not load results: ${String(e)}`; this.state.ready = true; })
      .finally(() => this.recompute());

    bus.on('EXPERIMENT_STARTED', ({ sessionId, participant }) => {
      this.names.set(sessionId, participant);
      this.state.last = null;
      this.recompute();
    });
    bus.on('EXPERIMENT_TERMINATED', ({ sessionId, survivalMs, cause }) => {
      const name = this.names.get(sessionId) ?? '';
      this.names.delete(sessionId);
      if (cause !== 'blink') return; // voided runs and operator resets do not count
      this.save({ sessionId, name: name.trim() || 'Anonymous', survivalMs, timestamp: this.wallClock() });
    });
  }

  subscribe = (l: () => void): (() => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  getSnapshot = (): PerformanceSnapshot => this.snap;

  /** Resolves when every pending load and save has finished (tests, and Admin Mode later). */
  settled(): Promise<void> { return this.queue; }

  /** Deletes every stored result. For Admin Mode (Phase 9). */
  clearAll(): Promise<void> {
    return this.enqueue(async () => {
      await this.store?.clear();
      this.results = [];
      this.state.last = null;
    });
  }

  private save(r: StoredResult): void {
    this.state.saving = true;
    this.recompute();
    void this.enqueue(async () => {
      try {
        if (!this.store) throw new Error('no storage available');
        await this.store.put(r);
        this.state.error = '';
      } catch (e) {
        // Keep the result for this session anyway, so the player still sees their rank.
        this.state.error = `Result kept in memory only, saving failed: ${String(e)}`;
      }
      this.results = [...this.results.filter((x) => x.sessionId !== r.sessionId), r];
      const a = assess(this.results, r.sessionId)!;
      this.state.last = { sessionId: r.sessionId, name: r.name, survivalMs: r.survivalMs, ...a };
      this.state.saving = false;
      this.bus.emit('RESULT_SAVED', { sessionId: r.sessionId, participant: r.name, survivalMs: r.survivalMs, rank: a.rank, personalBest: a.personalBest });
    });
  }

  private enqueue(job: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(job).finally(() => this.recompute());
    return this.queue;
  }

  /** Key of the participant currently playing (for "next to beat", which skips yourself). */
  static keyOf(name: string): string { return participantKey(name); }

  private recompute(): void {
    this.snap = {
      ready: this.state.ready,
      storage: this.store?.kind ?? 'loading',
      error: this.state.error,
      board: leaderboard(this.results),
      summary: summarize(this.results),
      sortedTimes: this.results.map((r) => r.survivalMs).sort((a, b) => a - b),
      curve: survivalCurve(this.results),
      last: this.state.last,
      saving: this.state.saving,
    };
    this.listeners.forEach((l) => l());
  }
}
