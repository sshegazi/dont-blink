import { game } from '../../game';
import { useElapsed } from '../hooks/useElapsed';
import { formatTime } from '../format';
import { DEFAULT_SETTINGS } from '../../core/config';
import { useGame } from '../hooks/useGame';
import { useVision } from '../hooks/useVision';
import { useHorror } from '../hooks/useHorror';
import { useOrchestrator } from '../hooks/useOrchestrator';
import { GlassRoom } from '../components/GlassRoom';
import { HiddenCamera } from '../components/HiddenCamera';

/**
 * The active survival screen. The room gets the screen: a small timer top-left, and tracking
 * feedback only when the player can act on it. AI state, threat values and the leaderboard live in
 * the AI Control Center (the professor's view); the result screen shows the leaderboard.
 */
export function Game() {
  const { paused } = useGame(game);
  const v = useVision();
  const h = useHorror();
  const o = useOrchestrator();
  const ms = useElapsed(game, true);
  const hint = positionHint(v.faceFound, v.offAxis, v.faceWidth);
  const milestone = o.milestone && ms - o.milestone.atMs < 3500 && !paused ? o.milestone : null;

  return (
    <main className="game-room" aria-label="Experiment">
      <HiddenCamera />
      <GlassRoom scene={h.scene} visuals={h.visuals}>
        <p className={`hud-timer${paused ? ' hud-paused' : ''}`} aria-label="Survival time">{formatTime(ms)}</p>
        {milestone && <p className="hud-milestone" key={milestone.level}>{milestone.label}</p>}
        {paused ? (
          <div className="hud-alert" role="alert">
            <b>Tracking lost.</b> Look at the screen. The timer is paused until your face is found.
          </div>
        ) : hint ? (
          <p className="hud-hint" role="status">{hint}</p>
        ) : null}
      </GlassRoom>
      {import.meta.env.DEV && (
        <button className="btn btn-quiet dev-blink" onClick={() => game.eliminate()}>Simulate blink (dev only)</button>
      )}
    </main>
  );
}

/** One short instruction the player can follow, or null when the position is fine. */
function positionHint(faceFound: boolean, offAxis: boolean, width: number): string | null {
  const b = DEFAULT_SETTINGS.blink;
  if (!faceFound) return null; // handled by the tracking-lost alert once the detector gives up
  if (offAxis) return 'Face the screen';
  if (width > 0 && width < b.minFaceWidth) return 'Come a little closer';
  if (width > b.maxFaceWidth) return 'Move back a little';
  return null;
}
