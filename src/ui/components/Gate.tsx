import type { CSSProperties } from 'react';
import type { SceneState, ActiveVisual } from '../../agents/horror/horrorAgent';
import { TallFigure, DarkEyes } from './monsters';
import { ART } from '../sceneAssets';

/**
 * The gate the player stares at: a rusted iron double gate in a stone arch, over darkness.
 * Everything "behind the bars" is drawn here, BETWEEN the darkness and the gate leaves, so the bars
 * pass in front of it. Screen-wide effects (darkness, flashes, the crawl, the leap) are in HorrorLayer.
 * It draws the Horror Agent's state; it decides nothing.
 */
export function Gate({ scene, visuals }: { scene: SceneState; visuals: readonly ActiveVisual[] }) {
  const has = (e: ActiveVisual['effect']) => visuals.find((v) => v.effect === e);
  const rattle = has('rattle');
  const shadow = has('shadow');
  const eyes = has('eyes');
  const figure = has('figure');
  const face = has('face');
  const lit = visuals.find((v) => v.effect === 'flash' && v.flash);
  const dur = (v: ActiveVisual) => ({ '--d': `${v.durationMs}ms` } as CSSProperties);
  return (
    <div className={`gate-stage gate-${scene.gate}`} aria-hidden="true">
      <div className="gate-void">
        <div className="gate-fog" />
        {/* a flash lights the space BEHIND the bars, so whatever stands there becomes a black shape */}
        {lit && <div className="gate-lit" key={lit.key} />}
        {shadow && <div className={`gx gx-shadow gx-${shadow.variant}`} key={shadow.key} style={dur(shadow)}><TallFigure /></div>}
        {eyes && <div className={`gx gx-eyes gx-${eyes.variant} gx-eyes-${eyes.key % 3}`} key={eyes.key} style={dur(eyes)}><DarkEyes /></div>}
        {figure && <div className={`gx gx-figure gx-${figure.variant}`} key={figure.key} style={dur(figure)}><TallFigure /></div>}
        {face && (
          <div className={`gx gx-face gx-${face.variant}`} key={face.key} style={dur(face)}>
            <img src={ART.faceHollow} alt="" draggable={false} />
          </div>
        )}
      </div>
      <div className={`gate-leaf gate-left${rattle ? ` gate-rattle-${rattle.variant}` : ''}`} key={`l${rattle?.key ?? 0}`}><Leaf side="left" /></div>
      <div className={`gate-leaf gate-right${rattle ? ` gate-rattle-${rattle.variant}` : ''}`} key={`r${rattle?.key ?? 0}`}><Leaf side="right" /></div>
      <Arch />
    </div>
  );
}

/** One leaf of the gate: round bars, two rails, spikes, rust. The left leaf carries the chain. */
function Leaf({ side }: { side: 'left' | 'right' }) {
  const bars = [18, 54, 90, 126, 162, 198, 234, 270];
  return (
    <svg viewBox="0 0 300 420" preserveAspectRatio="none">
      <defs>
        <linearGradient id={`bar-${side}`} x1="0" x2="1">
          <stop offset="0%" stopColor="#0c0a08" />
          <stop offset="45%" stopColor="#3a2a1d" />
          <stop offset="60%" stopColor="#5a3f28" />
          <stop offset="100%" stopColor="#0a0806" />
        </linearGradient>
        <linearGradient id={`rail-${side}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#4a3523" /><stop offset="100%" stopColor="#120d09" />
        </linearGradient>
      </defs>
      {bars.map((x) => (
        <g key={x}>
          <rect x={x - 5} y="34" width="10" height="386" fill={`url(#bar-${side})`} />
          <path d={`M${x - 7} 36 L${x} 6 L${x + 7} 36 Z`} fill="#2b2017" />
          {/* acid rim light from the city, and rust streaks */}
          <rect x={x + 3} y="40" width="1.2" height="380" fill="rgba(182,255,60,0.18)" />
          <rect x={x - 3} y={120 + (x % 70)} width="5" height={40 + (x % 50)} fill="rgba(110,52,20,0.55)" />
        </g>
      ))}
      <rect x="0" y="70" width="300" height="16" fill={`url(#rail-${side})`} />
      <rect x="0" y="330" width="300" height="16" fill={`url(#rail-${side})`} />
      <rect x="0" y="70" width="300" height="1.4" fill="rgba(182,255,60,0.22)" />
      <rect x="0" y="330" width="300" height="1.4" fill="rgba(182,255,60,0.22)" />
      {side === 'left' ? (
        <g className="gate-chain">
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <ellipse key={i} cx={262 + (i % 2) * 6} cy={190 + i * 13} rx="7" ry="9" fill="none" stroke="#5a4a3a" strokeWidth="3.2" />
          ))}
          <rect x="250" y="282" width="34" height="30" rx="4" fill="#2e2620" stroke="#6b5a48" strokeWidth="2" />
          <path d="M258 282 V270 Q267 258 276 270 V282" fill="none" stroke="#6b5a48" strokeWidth="3.4" />
        </g>
      ) : (
        <rect x="0" y="34" width="8" height="386" fill="#0a0806" />
      )}
    </svg>
  );
}

/** Stone arch around the gate, catching a little neon. */
function Arch() {
  return (
    <svg className="gate-arch" viewBox="0 0 640 460" preserveAspectRatio="none">
      <path
        d="M0 460 V40 Q0 0 40 0 H600 Q640 0 640 40 V460 H600 V60 Q600 30 570 30 H70 Q40 30 40 60 V460 Z"
        fill="#0b100c" stroke="rgba(182,255,60,0.25)" strokeWidth="1.5"
      />
      <path d="M40 60 Q40 30 70 30 H570 Q600 30 600 60" fill="none" stroke="rgba(224,54,44,0.35)" strokeWidth="1" />
      {[90, 210, 330, 450, 560].map((x) => <rect key={x} x={x} y="8" width="2" height="18" fill="rgba(182,255,60,0.12)" />)}
    </svg>
  );
}
