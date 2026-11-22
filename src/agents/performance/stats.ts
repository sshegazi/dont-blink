/**
 * Pure statistics over stored results. No storage, no bus: easy to test and to explain.
 *
 * A StoredResult holds ONLY what CLAUDE.md rule 4 allows: name, survival time, timestamp, session id.
 * Everything else (rank, personal best, percentile, survival curve) is derived from those four.
 */
export interface StoredResult {
  sessionId: string;
  name: string;
  survivalMs: number;
  /** Wall-clock time the run ended (ms since 1970). */
  timestamp: number;
}

export interface BoardRow {
  rank: number;
  key: string;
  /** Display name: as typed in the participant's best attempt (the one on the board). */
  name: string;
  bestMs: number;
  attempts: number;
  bestSessionId: string;
}

/** "Ada", " ada ", "ADA" are one participant. */
export function participantKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

/**
 * Best attempt per participant, longest survival first. Ties go to whoever set the time first
 * (they held the record longer). Rank is position, 1-based.
 */
export function leaderboard(results: readonly StoredResult[]): BoardRow[] {
  const groups = new Map<string, StoredResult[]>();
  for (const r of results) {
    const k = participantKey(r.name);
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const rows = [...groups.entries()].map(([key, rs]) => {
    const best = rs.reduce((a, b) => (b.survivalMs > a.survivalMs || (b.survivalMs === a.survivalMs && b.timestamp < a.timestamp) ? b : a));
    return { key, name: best.name.trim(), bestMs: best.survivalMs, attempts: rs.length, bestSessionId: best.sessionId, bestAt: best.timestamp };
  });
  rows.sort((a, b) => b.bestMs - a.bestMs || a.bestAt - b.bestAt);
  return rows.map(({ bestAt: _, ...r }, i) => ({ ...r, rank: i + 1 }));
}

export interface RunAssessment {
  rank: number;
  participants: number;
  attempts: number;
  personalBest: boolean;
  /** The participant's best before this run, or null on a first attempt. */
  previousBestMs: number | null;
  /** Share (0..1) of all OTHER stored attempts that this run outlasted. Null when there are none. */
  percentile: number | null;
}

/** How one stored run compares, computed after it has been added to `results`. */
export function assess(results: readonly StoredResult[], sessionId: string): RunAssessment | null {
  const run = results.find((r) => r.sessionId === sessionId);
  if (!run) return null;
  const key = participantKey(run.name);
  const mine = results.filter((r) => participantKey(r.name) === key && r.sessionId !== sessionId);
  const previousBestMs = mine.length ? Math.max(...mine.map((r) => r.survivalMs)) : null;
  const board = leaderboard(results);
  const row = board.find((b) => b.key === key)!;
  const others = results.filter((r) => r.sessionId !== sessionId);
  return {
    rank: row.rank,
    participants: board.length,
    attempts: mine.length + 1,
    personalBest: previousBestMs === null || run.survivalMs > previousBestMs,
    previousBestMs,
    percentile: others.length ? others.filter((r) => r.survivalMs < run.survivalMs).length / others.length : null,
  };
}

/** Share (0..1) of stored attempts shorter than `ms`: "you are outlasting X% of attempts". */
export function outlasting(sortedTimes: readonly number[], ms: number): number | null {
  if (sortedTimes.length === 0) return null;
  let lo = 0, hi = sortedTimes.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (sortedTimes[mid]! < ms) lo = mid + 1; else hi = mid; }
  return lo / sortedTimes.length;
}

/** The leaderboard row just above a live time: who the player is about to overtake. */
export function nextToBeat(board: readonly BoardRow[], ms: number, selfKey?: string): BoardRow | null {
  let best: BoardRow | null = null;
  for (const r of board) if (r.bestMs > ms && r.key !== selfKey && (!best || r.bestMs < best.bestMs)) best = r;
  return best;
}

export interface Summary { runs: number; participants: number; medianMs: number | null; bestMs: number | null; meanMs: number | null }

export function summarize(results: readonly StoredResult[]): Summary {
  const t = results.map((r) => r.survivalMs).sort((a, b) => a - b);
  const n = t.length;
  const median = n === 0 ? null : n % 2 ? t[(n - 1) >> 1]! : (t[n / 2 - 1]! + t[n / 2]!) / 2;
  return {
    runs: n,
    participants: new Set(results.map((r) => participantKey(r.name))).size,
    medianMs: median,
    bestMs: n ? t[n - 1]! : null,
    meanMs: n ? t.reduce((a, b) => a + b, 0) / n : null,
  };
}

/**
 * Empirical survival function S(t): the share of subjects whose eyes were still open at time t.
 * This is the player-performance model. Every stored run ended in a blink, so there is no
 * censoring and this equals the Kaplan-Meier estimate. (Voided runs would be censored, but rule 4
 * forbids storing anything that would mark them, so they are left out; see docs/performance-agent.md.)
 * Returned as the steps of a step function: S is `p` from time `t` until the next step.
 */
export function survivalCurve(results: readonly StoredResult[]): { t: number; p: number }[] {
  const t = results.map((r) => r.survivalMs).sort((a, b) => a - b);
  const n = t.length;
  if (n === 0) return [];
  const steps = [{ t: 0, p: 1 }];
  for (let i = 0; i < n; i++) {
    if (i + 1 < n && t[i + 1] === t[i]) continue; // tied times drop together
    steps.push({ t: t[i]!, p: (n - i - 1) / n });
  }
  return steps;
}

/** S(t) read from the curve: the chance a subject is still going at time t. */
export function survivalAt(curve: readonly { t: number; p: number }[], ms: number): number | null {
  if (curve.length === 0) return null;
  let p = 1;
  for (const s of curve) { if (s.t <= ms) p = s.p; else break; }
  return p;
}
