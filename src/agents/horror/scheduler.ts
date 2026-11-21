/**
 * Timers the Horror Agent uses to play the cues of an event. Injected so tests control time
 * exactly instead of waiting for real seconds.
 */
export interface Scheduler {
  /** Run fn after ms. Returns a function that cancels it. */
  after(ms: number, fn: () => void): () => void;
}

export const realScheduler: Scheduler = {
  after(ms, fn) {
    const id = setTimeout(fn, ms);
    return () => clearTimeout(id);
  },
};

/** Test scheduler: nothing runs until advance() moves time forward. */
export class ManualScheduler implements Scheduler {
  private t = 0;
  private seq = 0;
  private jobs: { at: number; seq: number; fn: () => void }[] = [];

  after(ms: number, fn: () => void): () => void {
    const job = { at: this.t + Math.max(0, ms), seq: this.seq++, fn };
    this.jobs.push(job);
    return () => { this.jobs = this.jobs.filter((j) => j !== job); };
  }

  now(): number { return this.t; }
  pending(): number { return this.jobs.length; }

  /** Moves time forward, running due jobs in time order (jobs scheduled while running are honored). */
  advance(ms: number): void {
    const end = this.t + ms;
    for (;;) {
      const due = this.jobs.filter((j) => j.at <= end).sort((a, b) => a.at - b.at || a.seq - b.seq)[0];
      if (!due) break;
      this.jobs = this.jobs.filter((j) => j !== due);
      this.t = due.at;
      due.fn();
    }
    this.t = end;
  }
}
