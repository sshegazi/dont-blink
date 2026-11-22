import { game } from '../../game';
import { useGame } from '../hooks/useGame';
import { usePerformance } from '../hooks/usePerformance';
import { formatTime } from '../format';
import { Leaderboard } from '../components/Leaderboard';
import { useDemo } from '../hooks/useAdmin';

export function Result() {
  const { participant, survivalMs } = useGame(game);
  const { last, saving, summary, testRun } = usePerformance();
  const demo = useDemo();
  return (
    <main className="stage stage-wide">
      <h1 className="section-title">Result</h1>
      <div className="two-col">
        <section className="panel" aria-label="Your result">
          <p className="muted">Participant</p>
          <p className="result-name">{participant}</p>
          <p className="muted">Survival time</p>
          <p className="timer">{formatTime(survivalMs)}</p>
          {testRun ? <p className="muted">{demo.active ? 'Simulated run: this result was not saved.' : 'Test run: this result was not saved.'}</p> : saving || !last ? <p className="muted">Recording your result...</p> : (
            <ul className="result-facts">
              <li><b>Rank {last.rank}</b> of {last.participants} {last.participants === 1 ? 'subject' : 'subjects'}</li>
              <li>
                {last.previousBestMs === null ? 'First attempt recorded.'
                  : last.personalBest ? <>New personal best, <b>+{((last.survivalMs - last.previousBestMs) / 1000).toFixed(1)} s</b> on your previous {formatTime(last.previousBestMs)}.</>
                  : <>Your best is still {formatTime(last.previousBestMs)} (attempt {last.attempts}).</>}
              </li>
              {last.percentile !== null && (
                <li>You outlasted <b>{Math.round(last.percentile * 100)}%</b> of all {summary.runs - 1} other attempts.</li>
              )}
            </ul>
          )}
          <button className="btn" onClick={() => game.nextParticipant()}>Next participant</button>
        </section>
        <Leaderboard limit={10} highlight={participant.trim() || 'Anonymous'} />
      </div>
    </main>
  );
}
