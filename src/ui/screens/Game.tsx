import { game } from '../../game';
import { useElapsed } from '../hooks/useElapsed';
import { formatTime } from '../format';
import { threatForSurvival } from '../../core/config';
import type { ThreatLevel } from '../../core/events';
import { CameraPanel } from '../components/CameraPanel';
import { Leaderboard } from '../components/Leaderboard';
import { useGame } from '../hooks/useGame';
import { useVision } from '../hooks/useVision';

const LEVELS: ThreatLevel[] = ['CALM', 'UNEASY', 'DANGER', 'CRITICAL'];
const AGENTS = [
  ['Knowledge', 'phase 4'], ['Director', 'phase 5'], ['Horror', 'phase 6'], ['Performance', 'phase 8'],
];

export function Game() {
  const { paused } = useGame(game);
  const v = useVision();
  const ms = useElapsed(game, true);
  const threat = threatForSurvival(ms);
  const level = LEVELS.indexOf(threat);
  return (
    <main className="game">
      <section className="arena" aria-label="Experiment">
        <svg className="big-eye" viewBox="0 0 200 100" aria-hidden="true">
          <path d="M5 50Q100 -10 195 50Q100 110 5 50Z" fill="none" stroke="currentColor" strokeWidth="1.2" />
          <circle className="iris" cx="100" cy="50" r="22" fill="none" stroke="currentColor" strokeWidth="1.2" />
          <circle className="pupil" cx="100" cy="50" r="9" fill="currentColor" />
        </svg>
        <p className="arena-msg">{paused ? 'Tracking lost. Look at the camera.' : 'Keep your eyes open.'}</p>
        {paused && <p className="banner" role="alert">Timer paused until your face is found again</p>}
        <div className="notices" aria-live="polite">
          <p className="muted">No events yet. The Director connects in phase 5.</p>
        </div>
      </section>
      <aside className="side">
        <CameraPanel />
        <section className="panel" aria-label="Survival time">
          <h2 className="panel-title">Survival time</h2>
          <p className="timer">{formatTime(ms)}</p>
        </section>
        <section className="panel" aria-label="Threat level">
          <h2 className="panel-title">Threat level: {threat.toLowerCase()}</h2>
          <div className="threat">
            {LEVELS.map((l, i) => <span key={l} className={i <= level ? `on on-${i}` : ''} />)}
          </div>
        </section>
        <section className="panel" aria-label="AI system status">
          <h2 className="panel-title">AI system</h2>
          <ul className="agents">
            <li><span>Vision</span><span className={v.tracked ? 'ok' : 'muted'}>{v.tracked ? `tracking (${v.fps} fps)` : 'searching...'}</span></li>
            {AGENTS.map(([a, p]) => <li key={a}><span>{a}</span><span className="muted">offline ({p})</span></li>)}
          </ul>
        </section>
        <Leaderboard />
        {import.meta.env.DEV && (
          <button className="btn btn-quiet" onClick={() => game.eliminate()}>Simulate blink (dev only)</button>
        )}
      </aside>
    </main>
  );
}
