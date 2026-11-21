import { formatTime } from '../format';

export interface LeaderboardRow { name: string; bestMs: number }

/** Public leaderboard. Fed by the Performance Agent from Phase 8; until then it shows an empty state. */
export function Leaderboard({ rows = [] }: { rows?: LeaderboardRow[] }) {
  return (
    <section className="panel" aria-label="Leaderboard">
      <h2 className="panel-title">Leaderboard</h2>
      {rows.length === 0 ? (
        <p className="muted">No records yet.</p>
      ) : (
        <ol className="board">
          {rows.slice(0, 5).map((r, i) => (
            <li key={r.name} className={i === 0 ? 'board-top' : undefined}>
              <span>{i + 1}</span><span>{r.name}</span><span>{formatTime(r.bestMs)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
