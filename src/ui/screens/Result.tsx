import { game } from '../../game';
import { useGame } from '../hooks/useGame';
import { formatTime } from '../format';
import { Leaderboard } from '../components/Leaderboard';

export function Result() {
  const { participant, survivalMs } = useGame(game);
  return (
    <main className="stage stage-wide">
      <h1 className="section-title">Result</h1>
      <div className="two-col">
        <section className="panel" aria-label="Your result">
          <p className="muted">Participant</p>
          <p className="result-name">{participant}</p>
          <p className="muted">Survival time</p>
          <p className="timer">{formatTime(survivalMs)}</p>
          <p className="muted">Ranking and personal record arrive with the Performance Agent (phase 8).</p>
          <button className="btn" onClick={() => game.nextParticipant()}>Next participant</button>
        </section>
        <Leaderboard />
      </div>
    </main>
  );
}
