import { useHorror } from '../hooks/useHorror';
import { horror } from '../../runtime';
import { EVENT_FRAMES } from '../../ai/kb/eventFrames';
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
        <thead><tr><th>Event</th><th>Category</th><th>Intensity</th><th>Length</th><th>Cooldown</th><th>Cues</th><th>Flashes</th><th /></tr></thead>
        <tbody>
          {EVENT_FRAMES.map((f) => {
            const cues = HORROR_SCRIPTS[f.id] ?? [];
            return (
              <tr key={f.id}>
                <td>{f.name}</td>
                <td>{f.category}</td>
                <td>{f.intensity}</td>
                <td>{sec(f.durationMs)}</td>
                <td>{sec(f.cooldownMs)}</td>
                <td>{cues.length}</td>
                <td>{cues.filter((c) => c.kind === 'visual' && c.flash).length}</td>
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
        Preview plays an event here so an operator can check it by eye and ear. It is disabled during a run and is
        never sent to the Knowledge Base or the Director. Click anywhere first so the browser allows sound.
      </p>
    </section>
  );
}
