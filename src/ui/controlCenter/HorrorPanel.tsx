import { useHorror } from '../hooks/useHorror';
import { horror } from '../../runtime';
import { EVENT_FRAMES, ONCE_PER_RUN } from '../../ai/kb/eventFrames';

const THREATS = ['calm', 'uneasy', 'danger', 'critical'];
import { HORROR_SCRIPTS } from '../../agents/horror/horrorLibrary';
import { DEFAULT_SETTINGS } from '../../core/config';
import { formatTime } from '../format';

const sec = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** AI Control Center: what the Horror Agent is executing, its safety counters, and the event library. */
export function HorrorPanel() {
  const s = useHorror();
  return (
    <section className="panel">
      <div className="hp-grid">
        <div className="hp-stat">Now playing<b>{s.current ? s.current.name : s.paused ? 'frozen' : 'nothing'}</b></div>
        <div className="hp-stat">Ambient drone<b>{Math.round(s.ambient * 100)}%</b></div>
        <div className="hp-stat">Flashes shown<b>{s.flashes.shown}</b></div>
        <div className="hp-stat">Flashes softened<b>{s.flashes.softened}</b></div>
        <div className="hp-stat">Flash limit<b>{DEFAULT_SETTINGS.horror.maxFlashesPerSecond} / s</b></div>
      </div>

      <h3 className="panel-title">Execution log (this run)</h3>
      {s.log.length === 0 ? <p className="muted">No events yet.</p> : (
        <table className="hp-table">
          <thead><tr><th>Survival</th><th>Event</th><th>Outcome</th><th>Detail</th></tr></thead>
          <tbody>
            {[...s.log].reverse().slice(0, 15).map((e) => (
              <tr key={e.id}>
                <td>{formatTime(e.survivalMs)}</td>
                <td>{e.name}</td>
                <td className={`hp-out-${e.outcome}`}>{e.outcome}</td>
                <td className="muted">{e.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h3 className="panel-title">Event library (data: eventFrames.ts + horrorLibrary.ts)</h3>
      <table className="hp-table">
        <thead><tr><th>Event</th><th>Family</th><th>Intensity</th><th>From threat</th><th>Length</th><th>Settle</th><th>Cooldown</th><th>Reduced version</th><th /></tr></thead>
        <tbody>
          {EVENT_FRAMES.map((f) => {
            const script = HORROR_SCRIPTS[f.id];
            return (
              <tr key={f.id}>
                <td>{f.name}</td>
                <td>{f.family}</td>
                <td>{f.intensity}</td>
                <td>{THREATS[f.minThreat]}</td>
                <td>{sec(f.durationMs)}</td>
                <td>{sec(f.settleMs)}</td>
                <td>{f.cooldownMs >= ONCE_PER_RUN ? 'once per run' : sec(f.cooldownMs)}</td>
                <td>{script?.reduced ? 'yes' : '-'}</td>
                <td>
                  <button className="btn btn-quiet" disabled={s.active || s.current !== null} onClick={() => horror.preview(f.id)}>
                    preview
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="muted">
        Preview plays an event in the Live run camera feed above (screen-wide effects show over this page), so an operator can check it by eye and ear (the scene is
        restored afterwards). It is disabled during a run and never sent to the Knowledge Base or the Director.
        Click anywhere first so the browser allows sound. Tick "reduce effects" to preview the gentler versions.
      </p>
    </section>
  );
}
