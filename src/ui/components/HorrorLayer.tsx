import { useHorror } from '../hooks/useHorror';
import { useGame } from '../hooks/useGame';
import { game } from '../../game';
import { frameOf } from '../../ai/kb/eventFrames';
import type { CSSProperties } from 'react';

/**
 * Screen-wide horror: the darkness that spreads over the whole room, the light flashes, and the
 * blackout after a jumpscare. The creatures themselves are in the camera feed (HorrorFeed), which
 * fills the screen on its own for the biggest scares. Mounted once over every screen. Timing,
 * flash limits and reduced-effects choices were already made by the Horror Agent.
 */
export function HorrorLayer() {
  const { scene, visuals, current } = useHorror();
  const { paused } = useGame(game);
  // While tracking is lost the player must be able to read the prompt, so the darkness lifts.
  const dark = paused ? Math.min(scene.dark, 0.3) : scene.dark;
  // A flash is the lights coming on for an instant: the darkness lifts with it (same single flash).
  const flashing = visuals.some((v) => v.effect === 'flash' && v.flash);
  // A blackout inside an ordinary event is the feed dropping out (drawn in the feed). After a
  // jumpscare or the climax, the whole screen goes black.
  const family = current ? frameOf(current.eventId)?.family : undefined;
  const screenBlackout = family === 'scare' || family === 'climax';
  return (
    <div className="horror-layer" aria-hidden="true">
      <div className={`hx-dark${flashing ? ' hx-dark-lifted' : ''}`} style={{ opacity: flashing ? 0.08 : dark * 0.75 }} />
      {visuals.map((v) => {
        if (v.effect === 'flash') return v.flash ? <div key={v.key} className="hx-flash" /> : null;
        if (v.effect === 'blackout' && screenBlackout) {
          return <div key={v.key} className="hx-blackout" style={{ '--d': `${v.durationMs}ms` } as CSSProperties} />;
        }
        return null;
      })}
    </div>
  );
}
