import { useEffect, useRef, useState } from 'react';
import type { SceneState, ActiveVisual } from '../../agents/horror/horrorAgent';
import type { HorrorEngine } from '../horror3d/engine';
import { headAsset } from '../sceneAssets';

/**
 * The horror window: a live camera feed of a corridor in the facility (src/ui/horror3d). It sits
 * exactly where the eye (and later the gate) used to sit, in the same box. The Horror Agent decides
 * everything; this only draws it. For the biggest scares the feed briefly fills the screen.
 */
export function HorrorFeed({ scene, visuals, paused = false }: { scene: SceneState; visuals: readonly ActiveVisual[]; paused?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  const hud = useRef<HTMLDivElement>(null);
  const engine = useRef<HorrorEngine | null>(null);
  const [failed, setFailed] = useState(false);
  const clock = useClock();

  useEffect(() => {
    let alive = true;
    let e: HorrorEngine | null = null;
    import('../horror3d/engine').then(({ HorrorEngine }) => {
      if (!alive || !canvas.current || !screen.current || !hud.current) return;
      try {
        e = new HorrorEngine(canvas.current, screen.current, hud.current);
      } catch {
        setFailed(true); // no WebGL: the window stays dark, the game still works
        return;
      }
      engine.current = e;
      if (import.meta.env.DEV) ((window as unknown as { __feeds?: HorrorEngine[] }).__feeds ??= []).push(e);
      e.update({ scene, visuals, paused });
      e.start();
      void headAsset.then((h) => { if (h && alive) e?.setHead(h.geometry, h.map); });
    }).catch(() => setFailed(true));
    return () => { alive = false; e?.dispose(); engine.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { engine.current?.update({ scene, visuals, paused }); }, [scene, visuals, paused]);

  return (
    <div className="feed-stage" aria-hidden="true">
      <div className="feed-screen" ref={screen}>
        <canvas className="feed-canvas" ref={canvas} />
        <div className="feed-hud" ref={hud} data-cam="01" data-lowlight="0">
          <span className="feed-rec"><i />REC</span>
          <span className="feed-cam" />
          <span className="feed-time">{clock}</span>
          <span className="feed-tag">SUBLEVEL 3 · EAST</span>
          <span className="feed-low">LOW LIGHT</span>
          {failed && <span className="feed-nosignal">NO SIGNAL</span>}
        </div>
      </div>
    </div>
  );
}

/** A camcorder timestamp: today's date, but always the middle of the night, ticking. */
function useClock(): string {
  const [start] = useState(() => { const d = new Date(); d.setHours(3, 14, 7, 0); return { at: d.getTime(), real: Date.now() }; });
  const [, tick] = useState(0);
  useEffect(() => { const id = window.setInterval(() => tick((n) => n + 1), 1000); return () => window.clearInterval(id); }, []);
  const now = new Date(start.at + (Date.now() - start.real));
  const p = (n: number) => String(n).padStart(2, '0');
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  return `${months[now.getMonth()]} ${p(now.getDate())} ${now.getFullYear()}  ${p(now.getHours())}:${p(now.getMinutes())}:${p(now.getSeconds())}`;
}
