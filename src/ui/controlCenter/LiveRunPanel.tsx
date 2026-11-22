import { game } from '../../game';
import { useGame } from '../hooks/useGame';
import { useElapsed } from '../hooks/useElapsed';
import { useHorror } from '../hooks/useHorror';
import { useKnowledge } from '../hooks/useKnowledge';
import { usePerformance } from '../hooks/usePerformance';
import { useVision } from '../hooks/useVision';
import { formatTime } from '../format';
import { HorrorFeed } from '../components/HorrorFeed';
import { HiddenCamera } from '../components/HiddenCamera';
import { useSceneAssets } from '../sceneAssets';
import { audio } from '../../runtime';
import { outlasting, nextToBeat, participantKey } from '../../agents/performance/stats';
import { useMirrored } from '../operator/OperatorContext';

/**
 * The professor's view of the run: the camera feed as the player sees it, plus timer, threat, tracking,
 * scene state and live standing. Horror previews from the panel below play here.
 */
export function LiveRunPanel() {
  const { phase, paused, participant } = useGame(game);
  const active = phase === 'ACTIVE';
  const mirrored = useMirrored(); // in the second-screen window the player's own screen already holds the camera
  const ms = useElapsed(game, active);
  const h = useHorror();
  const k = useKnowledge();
  const v = useVision();
  const perf = usePerformance();
  const assets = useSceneAssets();
  const share = active ? outlasting(perf.sortedTimes, ms) : null;
  const next = active ? nextToBeat(perf.board, ms, participantKey(participant)) : null;
  return (
    <section className="panel live-run">
      {/* Switching to this view mid-run must not pause the camera (see HiddenCamera). */}
      {active && !mirrored && <HiddenCamera />}
      <div className="arena gate-preview"><HorrorFeed scene={h.scene} visuals={h.visuals} paused={paused} /></div>
      <div className="hp-grid">
        <div className="hp-stat">Participant<b>{active ? participant || 'Anonymous' : 'no run'}</b></div>
        <div className="hp-stat">Survival<b>{active ? formatTime(ms) : '-'}</b></div>
        <div className="hp-stat">Threat<b>{active ? k.threat.toLowerCase() : '-'}</b></div>
        <div className="hp-stat">Tracking<b className={paused ? 'warn-text' : ''}>{!active ? '-' : paused ? 'lost (paused)' : v.tracked ? `ok, ${v.fps} fps` : 'searching'}</b></div>
        <div className="hp-stat">The Watcher<b>{['not there', 'far end', 'halfway', 'close', 'at the camera'][h.scene.watcher]}</b></div>
        <div className="hp-stat">Tension (heartbeat)<b>{Math.round(h.tension * 100)}%</b></div>
        <div className="hp-stat">Ambience<b>{h.ambience.slice(-3).map((x) => x.id.replace(/_/g, ' ')).join(', ') || 'quiet'}</b></div>
        <div className="hp-stat">Darkness<b>{Math.round(h.scene.dark * 100)}%</b></div>
        <div className="hp-stat">Now playing<b>{h.current ? h.current.name : 'nothing'}</b></div>
        <div className="hp-stat">Standing<b>{share === null ? '-' : `ahead of ${Math.round(share * 100)}%`}</b>{next && <span className="muted"> next: {next.name} {formatTime(next.bestMs)}</span>}</div>
      </div>
      <p className="muted">
        Head scan: {assets.status === 'ready' ? 'loaded' : assets.status === 'loading' ? 'loading...' : `problem: ${assets.error}`}.
        Sound: {audio.status === 'ready' ? 'samples and synthesized sounds ready' : audio.status === 'loading' ? 'loading...' : 'synthesized only (samples not loaded)'}.
        Open this Control Center in the same tab as the game (a second tab runs a separate copy and cannot see the run). The second-screen window belongs to the game tab and shows the same run, but the full-screen effects (darkness, flashes, the scares that fill the screen) are drawn only over the player's own window.
      </p>
    </section>
  );
}
