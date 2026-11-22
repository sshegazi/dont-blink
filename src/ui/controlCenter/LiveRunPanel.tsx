import { game } from '../../game';
import { useGame } from '../hooks/useGame';
import { useElapsed } from '../hooks/useElapsed';
import { useHorror } from '../hooks/useHorror';
import { useKnowledge } from '../hooks/useKnowledge';
import { usePerformance } from '../hooks/usePerformance';
import { useVision } from '../hooks/useVision';
import { formatTime } from '../format';
import { GlassRoom } from '../components/GlassRoom';
import { HiddenCamera } from '../components/HiddenCamera';
import { useSceneAssets } from '../sceneAssets';
import { audio } from '../../runtime';
import { outlasting, nextToBeat, participantKey } from '../../agents/performance/stats';

/**
 * The professor's view of the run: what the player sees (the room), plus the values that used to
 * crowd the player's screen: timer, threat, tracking, scene state, live standing.
 * Horror previews from the panel below play in this room view.
 */
export function LiveRunPanel() {
  const { phase, paused, participant } = useGame(game);
  const active = phase === 'ACTIVE';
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
      {active && <HiddenCamera />}
      <GlassRoom scene={h.scene} visuals={h.visuals} className="glass-preview" />
      <div className="hp-grid">
        <div className="hp-stat">Participant<b>{active ? participant || 'Anonymous' : 'no run'}</b></div>
        <div className="hp-stat">Survival<b>{active ? formatTime(ms) : '-'}</b></div>
        <div className="hp-stat">Threat<b>{active ? k.threat.toLowerCase() : '-'}</b></div>
        <div className="hp-stat">Tracking<b className={paused ? 'warn-text' : ''}>{!active ? '-' : paused ? 'lost (paused)' : v.tracked ? `ok, ${v.fps} fps` : 'searching'}</b></div>
        <div className="hp-stat">Pane<b>{h.scene.pane}</b></div>
        <div className="hp-stat">Far lamp<b>{h.scene.lamp}</b></div>
        <div className="hp-stat">Now playing<b>{h.current ? h.current.name : 'nothing'}</b></div>
        <div className="hp-stat">Standing<b>{share === null ? '-' : `ahead of ${Math.round(share * 100)}%`}</b>{next && <span className="muted"> next: {next.name} {formatTime(next.bestMs)}</span>}</div>
      </div>
      <p className="muted">
        Room files: {assets.status === 'ready' ? 'loaded' : assets.status === 'loading' ? 'loading...' : `problem: ${assets.error}`}.
        Sound: {audio.status === 'ready' ? 'recorded room tone and samples' : audio.status === 'loading' ? 'loading...' : 'synthesized fallback (samples not loaded)'}.
        Open this Control Center in the same tab as the game (a second tab runs a separate copy and cannot see the run).
      </p>
    </section>
  );
}
