import type { CSSProperties } from 'react';
import { useHorror } from '../hooks/useHorror';
import { useGame } from '../hooks/useGame';
import { game } from '../../game';
import { ART } from '../sceneAssets';

/**
 * Screen-wide horror: the darkness, light flashes, blackouts, the crawler coming out of the gate
 * and the leap at the screen. Mounted once over every screen, so Control Center previews show too.
 * Timing, flash limits and reduced-effects choices were already made by the Horror Agent.
 */
export function HorrorLayer() {
  const { scene, visuals } = useHorror();
  const { paused } = useGame(game);
  // While tracking is lost the player must be able to read the prompt, so the darkness lifts.
  const dark = paused ? Math.min(scene.dark, 0.3) : scene.dark;
  // A flash is the lights coming on for an instant: the darkness lifts with it (same single flash).
  const flashing = visuals.some((v) => v.effect === 'flash' && v.flash);
  return (
    <div className="horror-layer" aria-hidden="true">
      <div className={`hx-dark${flashing ? ' hx-dark-lifted' : ''}`} style={{ opacity: flashing ? 0.08 : dark * 0.88 }} />
      {visuals.map((v) => {
        const style = { '--d': `${v.durationMs}ms` } as CSSProperties;
        switch (v.effect) {
          case 'flash':
            return v.flash ? <div key={v.key} className="hx-flash" /> : null;
          case 'blackout':
            return <div key={v.key} className="hx-blackout" style={style} />;
          case 'crawl':
            return (
              <div key={v.key} className={`hx-crawl hx-${v.variant}`} style={style}>
                <img className="hx-crawler" src={ART.crawler} alt="" draggable={false} />
              </div>
            );
          case 'leap':
            return (
              <div key={v.key} className={`hx-leap hx-${v.variant}`} style={style}>
                <img src={ART.faceFolded} alt="" draggable={false} />
              </div>
            );
          default:
            return null; // shadow, eyes, figure, face and rattle are drawn behind the bars (Gate)
        }
      })}
    </div>
  );
}
