import { formatTime } from '../format';
import { usePerformance } from '../hooks/usePerformance';
import { participantKey } from '../../agents/performance/stats';

/** Public leaderboard: best attempt per participant, from the Performance Agent. */
export function Leaderboard({ limit = 5, highlight }: { limit?: number; highlight?: string }) {
  const { board, ready } = usePerformance();
  const me = highlight ? participantKey(highlight) : null;
  const top = board.slice(0, limit);
  const mine = me ? board.find((r) => r.key === me) : undefined;
  const showMine = mine && mine.rank > limit;
  return (
    <section className="panel" aria-label="Leaderboard">
      <h2 className="panel-title">Leaderboard</h2>
      {!ready ? <p className="muted">Loading...</p> : board.length === 0 ? (
        <p className="muted">No records yet. Be the first.</p>
      ) : (
        <ol className="board">
          {top.map((r) => (
            <li key={r.key} className={[r.rank === 1 ? 'board-top' : '', r.key === me ? 'board-me' : ''].join(' ').trim() || undefined}>
              <span>{r.rank}</span><span>{r.name}</span><span>{formatTime(r.bestMs)}</span>
            </li>
          ))}
          {showMine && (
            <li className="board-me board-gap">
              <span>{mine.rank}</span><span>{mine.name}</span><span>{formatTime(mine.bestMs)}</span>
            </li>
          )}
        </ol>
      )}
    </section>
  );
}
