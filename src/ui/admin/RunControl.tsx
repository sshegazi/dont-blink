import { useState } from 'react';
import { game } from '../../game';
import { orchestrator, settings } from '../../runtime';
import { useGame } from '../hooks/useGame';
import { useTestingMode } from '../hooks/useAdmin';

const PHASE_TEXT: Record<string, string> = {
  WELCOME: 'start screen', REGISTRATION: 'name entry', CALIBRATION: 'calibration', COUNTDOWN: 'countdown',
  ACTIVE: 'a run is in progress', ELIMINATED: 'elimination screen', RESULT: 'result screen',
};

export function RunControl() {
  const { phase, participant } = useGame(game);
  const testing = useTestingMode();
  const [sure, setSure] = useState(false);
  const canCancel = phase !== 'WELCOME' && phase !== 'ELIMINATED';
  const run = phase === 'ACTIVE';

  return (
    <section className="panel" aria-label="Run control">
      <h2 className="panel-title">Run control</h2>
      <p className="muted">Now: <b>{PHASE_TEXT[phase]}</b>{participant && phase !== 'WELCOME' ? ` (${participant})` : ''}</p>

      <label className={`admin-toggle${testing ? ' on' : ''}`}>
        <input type="checkbox" checked={testing} onChange={(e) => settings.setTestingMode(e.target.checked)} />
        <span><b>Testing mode</b>: runs are played but not saved, not ranked, not on the leaderboard.</span>
      </label>
      <p className="muted small">Testing mode switches itself off when the page reloads. While it is on, a badge shows on every screen.</p>

      <div className="admin-actions">
        {!sure ? (
          <button className="btn btn-quiet" disabled={!canCancel} onClick={() => (run ? setSure(true) : orchestrator.adminReset())}>
            {run ? 'Cancel the run in progress' : 'Return to the start screen'}
          </button>
        ) : (
          <>
            <span className="warn-text">Cancel this run? The participant gets no score.</span>
            <button className="btn" onClick={() => { orchestrator.adminReset(); setSure(false); }}>Yes, cancel it</button>
            <button className="btn btn-quiet" onClick={() => setSure(false)}>Keep playing</button>
          </>
        )}
      </div>
    </section>
  );
}
