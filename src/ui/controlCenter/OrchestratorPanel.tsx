import { useOrchestrator } from '../hooks/useOrchestrator';
import { orchestrator } from '../../runtime';
import { POLICIES } from '../../orchestrator/coordinator';
import { DEFAULT_SETTINGS } from '../../core/config';
import { formatTime } from '../format';

const sec = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** AI Control Center: the agent registry, the coordination policies and their decisions, and the last run report. */
export function OrchestratorPanel() {
  const s = useOrchestrator();
  const cfg = DEFAULT_SETTINGS.orchestrator;
  const r = s.lastReport;
  return (
    <section className="panel">
      <div className="hp-grid">
        <div className="hp-stat">Session<b>{s.session ? s.session.participant || 'anonymous' : 'none'}</b>{s.session && <span className="muted"> {s.session.id.slice(0, 8)}</span>}</div>
        <div className="hp-stat">Camera feed<b className={s.feed.stalled ? 'warn-text' : ''}>{s.feed.stalled ? 'stalled' : s.feed.silentMs === null ? 'idle' : 'live'}</b></div>
        <div className="hp-stat">Feed stalls<b>{s.feed.stalls}</b></div>
        <div className="hp-stat">Approved<b>{s.tally.APPROVE ?? 0}</b></div>
        <div className="hp-stat">Vetoed<b>{Object.entries(s.tally).filter(([k]) => k !== 'APPROVE').reduce((a, [, v]) => a + v, 0)}</b></div>
      </div>

      <h3 className="panel-title">Agents (registry)</h3>
      <table className="hp-table">
        <thead><tr><th>Agent</th><th>State</th><th>Detail</th><th>Role</th></tr></thead>
        <tbody>
          {s.agents.map((a) => (
            <tr key={a.name}>
              <td>{a.name}</td>
              <td className={`ag-${a.state}`}>{a.state}</td>
              <td>{a.detail}</td>
              <td className="muted">{a.role}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3 className="panel-title">Coordination policies (checked in order; the first match vetoes)</h3>
      <table className="hp-table">
        <thead><tr><th>#</th><th>Policy</th><th>Rule</th><th>Vetoes this run</th></tr></thead>
        <tbody>
          {POLICIES.map((p, i) => (
            <tr key={p.id}>
              <td>{i + 1}</td>
              <td>{p.id}</td>
              <td className="muted">
                {p.description}
                {p.id === 'SETTLE-IN' && ` (${sec(cfg.settleMs)})`}
                {p.id === 'RECOVERY' && ` (${sec(cfg.recoveryMs)})`}
              </td>
              <td>{s.tally[p.id] ?? 0}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <label className="hp-hold">
        <input type="checkbox" checked={s.hold} onChange={(e) => orchestrator.setHold(e.target.checked)} />
        Hold all scares (operator). The run, timer and blink detection carry on normally.
      </label>

      <h3 className="panel-title">Arbitration log: Director proposals and the Orchestrator's answers</h3>
      {s.arbitrations.length === 0 ? <p className="muted">No proposals yet this run.</p> : (
        <table className="hp-table">
          <thead><tr><th>Survival</th><th>Decision</th><th>Event</th><th>Answer</th><th>Why</th></tr></thead>
          <tbody>
            {[...s.arbitrations].reverse().slice(0, 15).map((a) => (
              <tr key={a.id}>
                <td>{formatTime(a.survivalMs)}</td>
                <td>#{a.decisionId}</td>
                <td>{a.name}</td>
                <td className={a.approved ? 'hp-out-played' : 'hp-out-rejected'}>{a.approved ? 'approved' : `vetoed: ${a.policy}`}</td>
                <td className="muted">{a.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h3 className="panel-title">Last run report</h3>
      {!r ? <p className="muted">No run has finished yet.</p> : (
        <table className="hp-table">
          <tbody>
            <tr><th>Participant</th><td>{r.participant || 'anonymous'}</td><th>Ended by</th><td>{r.cause === 'blink' ? 'blink' : r.cause === 'tracking_void' ? 'tracking loss (voided)' : 'operator reset'}</td></tr>
            <tr><th>Survival</th><td>{formatTime(r.survivalMs)}</td><th>Counts for leaderboard</th><td>{r.counts ? 'yes' : 'no'}</td></tr>
            <tr><th>Director decisions</th><td>{r.decisions}</td><th>Vetoed</th><td>{r.vetoes}</td></tr>
            <tr><th>Events played</th><td>{r.eventsPlayed}</td><th>Events cancelled</th><td>{r.eventsCancelled}</td></tr>
            <tr><th>Tracking losses</th><td>{r.trackingLosses} ({sec(r.trackingLostMs)})</td><th>Feed stalls</th><td>{r.feedStalls}</td></tr>
            <tr><th>Peak threat</th><td>{r.peakThreat.toLowerCase()}</td><th>Milestones</th><td>{r.milestones.map((m) => `${m.label} at ${formatTime(m.atMs)}`).join(', ') || 'none'}</td></tr>
          </tbody>
        </table>
      )}
    </section>
  );
}
