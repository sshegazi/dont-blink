import { useState } from 'react';
import { demo } from '../../runtime';
import { useGame } from '../hooks/useGame';
import { game } from '../../game';
import { useDemo } from '../hooks/useAdmin';
import { SIM_PROFILES, SIM_PROFILE_IDS, isSimProfileId, type SimProfileId } from '../../agents/vision/simulatedParticipant';

const PROFILE_HELP: Record<SimProfileId, string> = {
  steady: 'usually lasts over a minute',
  average: 'usually lasts about half a minute',
  nervous: 'usually blinks within 20 seconds',
};

/** Demo mode: a simulated participant plays a whole run, so the game can be shown without a webcam or a volunteer. */
export function DemoPanel({ embedded = false }: { embedded?: boolean }) {
  const d = useDemo();
  const { phase } = useGame(game);
  const [profile, setProfile] = useState<SimProfileId>('average');
  const [seedText, setSeedText] = useState('');
  const [loop, setLoop] = useState(false);
  const canStart = phase === 'WELCOME' || phase === 'REGISTRATION' || phase === 'RESULT';

  const start = () => {
    const typed = Number(seedText);
    const seed = seedText.trim() !== '' && Number.isFinite(typed) ? Math.floor(Math.abs(typed)) : Math.floor(Math.random() * 1_000_000);
    if (!demo.start({ profile, seed, loop })) return;
    // The visitors' screen is the player view. From the main window, go there so the demo plays where people look.
    if (!embedded && window.location.hash !== '' && window.location.hash !== '#/') window.location.hash = '#/';
  };

  return (
    <section className="panel" aria-label="Demo mode">
      <h2 className="panel-title">Demo mode</h2>
      <p className="muted">
        A simulated participant plays a whole run with no webcam and no volunteer. It goes through the real blink
        detector and the real kill-switch, and its results are never saved.
      </p>

      <div className="demo-grid">
        <label>Participant
          <select value={profile} disabled={d.active} onChange={(e) => { if (isSimProfileId(e.target.value)) setProfile(e.target.value); }}>
            {SIM_PROFILE_IDS.map((id) => <option key={id} value={id}>{SIM_PROFILES[id].label}: {PROFILE_HELP[id]}</option>)}
          </select>
        </label>
        <label>Seed (blank = random)
          <input type="number" min={0} step={1} value={seedText} disabled={d.active} placeholder="random" onChange={(e) => setSeedText(e.target.value)} />
        </label>
      </div>
      <label className="admin-toggle">
        <input type="checkbox" checked={loop} disabled={d.active} onChange={(e) => setLoop(e.target.checked)} />
        <span><b>Keep going</b>: after each result, start another simulated run (for an unattended screen).</span>
      </label>

      <div className="admin-actions">
        {!d.active
          ? <button className="btn" disabled={!canStart} onClick={start}>Start a simulated participant</button>
          : <button className="btn" onClick={() => demo.stop('Stopped by the operator.')}>Stop the demo</button>}
      </div>
      {!d.active && !canStart && <p className="muted small">Finish or cancel the current run first.</p>}
      <p className="muted small demo-status" role="status">
        {d.active ? `Demo running (${SIM_PROFILES[d.profile].label.toLowerCase()}${d.loop ? ', repeating' : ''}). Runs finished: ${d.runs}.` : d.message || 'Demo is off.'}
      </p>
    </section>
  );
}
