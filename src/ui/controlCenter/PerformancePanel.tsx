import { usePerformance } from '../hooks/usePerformance';
import { formatTime } from '../format';
import { SurvivalChart } from './SurvivalChart';

const t = (ms: number | null) => (ms === null ? '-' : formatTime(Math.round(ms)));

/** AI Control Center: stored results, the full leaderboard, and the player-performance model S(t). */
export function PerformancePanel() {
  const s = usePerformance();
  return (
    <section className="panel">
      {s.error && <p className="banner">{s.error}</p>}
      {s.storage === 'memory' && (
        <p className="banner">IndexedDB is not available in this browser, so results only last until the page reloads.</p>
      )}
      <div className="hp-grid">
        <div className="hp-stat">Storage<b>{s.storage === 'indexeddb' ? 'on this laptop' : s.storage}</b></div>
        <div className="hp-stat">Runs stored<b>{s.summary.runs}</b></div>
        <div className="hp-stat">Participants<b>{s.summary.participants}</b></div>
        <div className="hp-stat">Median survival<b>{t(s.summary.medianMs)}</b></div>
        <div className="hp-stat">Record<b>{t(s.summary.bestMs)}</b></div>
      </div>

      <h3 className="panel-title">Survival curve S(t): share of subjects whose eyes were still open at time t</h3>
      <SurvivalChart curve={s.curve} runs={s.summary.runs} />
      <p className="muted">
        This is the player-performance model. It is built only from stored results (each one ended in a blink), so it
        equals the Kaplan-Meier estimate. The game reads the same data live: "ahead of X% of attempts" during a run is 1 − S(t).
      </p>

      <h3 className="panel-title">Leaderboard (best attempt per participant)</h3>
      {s.board.length === 0 ? <p className="muted">No records yet.</p> : (
        <table className="hp-table">
          <thead><tr><th>#</th><th>Participant</th><th>Best</th><th>Attempts</th></tr></thead>
          <tbody>
            {s.board.map((r) => (
              <tr key={r.key} className={s.last && r.bestSessionId === s.last.sessionId ? 'chosen' : ''}>
                <td>{r.rank}</td><td>{r.name}</td><td>{formatTime(r.bestMs)}</td><td>{r.attempts}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="muted">Stored per run: name, survival time, timestamp and session id. Nothing else, and no camera images.</p>
    </section>
  );
}
