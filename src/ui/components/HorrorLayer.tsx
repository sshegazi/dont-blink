import { useEffect, useRef, type CSSProperties } from 'react';
import { useHorror } from '../hooks/useHorror';
import type { ActiveVisual } from '../../agents/horror/horrorAgent';

/**
 * Draws whatever visual cues the Horror Agent has active. It decides nothing: timing, flash limits
 * and reduced-effects choices were already made by the agent (see ActiveVisual.variant / flash).
 * Mounted once over every screen, so Control Center previews show too.
 */
export function HorrorLayer() {
  const { visuals } = useHorror();

  // Screen-wide effects (tearing, dimming) are applied as attributes so CSS can reach the game view.
  useEffect(() => {
    const root = document.documentElement;
    const tags = visuals.map((v) => `${v.effect}-${v.variant}`).concat(visuals.map((v) => v.effect));
    root.dataset.horror = [...new Set(tags)].join(' ');
    return () => { root.dataset.horror = ''; };
  }, [visuals]);

  return (
    <div className="horror-layer" aria-hidden="true">
      {visuals.map((v) => <Visual key={v.key} v={v} />)}
    </div>
  );
}

function Visual({ v }: { v: ActiveVisual }) {
  const style = { '--d': `${v.durationMs}ms` } as CSSProperties;
  const cls = (name: string) => `hx hx-${name} hx-${v.variant}`;
  switch (v.effect) {
    case 'shadow':
      return <div className={cls('shadow')} style={style}><Figure /></div>;
    case 'static':
      return <div className={cls('static')} style={style}><Noise soft={v.variant === 'soft'} /></div>;
    case 'eye':
      return <div className={`${cls('eye')} hx-corner-${v.key % 4}`} style={style}><WatchingEye /></div>;
    case 'dim':
      return <div className={cls('dim')} style={style} />;
    case 'face':
      return <div className={cls('face')} style={style}><Face /></div>;
    case 'distort':
      return <div className={cls('tear')} style={style}><i /><i /><i /></div>;
    case 'red':
      return (
        <div className={cls('red')} style={style}>
          {v.flash && <div className="hx-flash hx-flash-red" />}
          <p className="hx-red-text">Subject vitals irregular</p>
        </div>
      );
    case 'error':
      return (
        <div className={cls('error')} style={style}>
          <div className="hx-window" role="presentation">
            <div className="hx-window-title"><span>containment_core.exe</span><span>×</span></div>
            <div className="hx-window-body">
              <p><strong>Fatal exception 0x0000BL1NK</strong></p>
              <p>Observation feed integrity compromised.<br />Subject must not look away.</p>
              <div className="hx-progress"><span /></div>
              <p className="hx-garble">r̷e̵s̶t̸o̷r̴i̵n̷g̶ ̵c̸o̵n̶t̷a̴i̵n̸m̷e̶n̵t̸.̷.̵.</p>
            </div>
          </div>
        </div>
      );
    case 'scare':
      return (
        <div className={cls('scare')} style={style}>
          {v.flash && <div className="hx-flash" />}
          <Face scream />
        </div>
      );
  }
}

/** Analog TV static: low-resolution grey noise, redrawn about 15 times a second (6 when soft). */
function Noise({ soft }: { soft: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const w = (c.width = 160), h = (c.height = 90);
    const img = ctx.createImageData(w, h);
    let raf = 0, last = 0;
    const frameMs = soft ? 160 : 66;
    const draw = (t: number) => {
      if (t - last >= frameMs) {
        last = t;
        for (let i = 0; i < img.data.length; i += 4) {
          // Mid-grey range only, so the average brightness stays flat: noise, not flashing.
          const g = 40 + Math.random() * 110;
          img.data[i] = img.data[i + 1] = img.data[i + 2] = g;
          img.data[i + 3] = 255;
        }
        ctx.putImageData(img, 0, 0);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [soft]);
  return <canvas ref={ref} className="hx-noise" />;
}

function Figure() {
  return (
    <svg viewBox="0 0 120 400" className="hx-figure">
      <defs>
        <filter id="hx-blur"><feGaussianBlur stdDeviation="2.2" /></filter>
      </defs>
      <g filter="url(#hx-blur)" fill="#020202">
        <ellipse cx="60" cy="38" rx="17" ry="22" />
        <path d="M52 58 L68 58 L70 80 L92 92 L98 230 L90 330 L84 232 L80 140 L76 250 L74 396 L64 396 L60 260 L56 396 L46 396 L44 250 L40 140 L36 232 L30 330 L22 230 L28 92 L50 80 Z" />
      </g>
    </svg>
  );
}

function WatchingEye() {
  return (
    <svg viewBox="0 0 120 60" className="hx-watch">
      <path d="M4 30 Q60 -6 116 30 Q60 66 4 30 Z" fill="#d8d2c4" stroke="#1a1a1a" strokeWidth="2" />
      <g className="hx-watch-iris">
        <circle cx="60" cy="30" r="15" fill="#3b3a32" />
        <circle cx="60" cy="30" r="7" fill="#050505" />
        <circle cx="55" cy="25" r="2.2" fill="#e8e4da" opacity="0.8" />
      </g>
      <path d="M14 26 Q40 22 60 30" stroke="#6b1d16" strokeWidth="0.8" fill="none" opacity="0.7" />
      <path d="M106 34 Q84 38 70 33" stroke="#6b1d16" strokeWidth="0.8" fill="none" opacity="0.7" />
    </svg>
  );
}

/**
 * An original face, built to unsettle rather than look like a mask: warped outline (turbulence
 * displacement), mottled skin, light from below, sunken black sockets that bleed downward, and a
 * torn mouth. Desaturated to match the cinematic palette.
 */
function Face({ scream = false }: { scream?: boolean }) {
  const id = scream ? 'hxs' : 'hxf';
  return (
    <svg viewBox="0 0 200 280" className="hx-face-svg">
      <defs>
        <filter id={`${id}-warp`} x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed={scream ? 7 : 3} />
          <feDisplacementMap in="SourceGraphic" scale={scream ? 14 : 9} />
        </filter>
        <filter id={`${id}-skin`}>
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="3" seed="11" result="n" />
          <feColorMatrix in="n" type="matrix" values="0 0 0 0 0.1  0 0 0 0 0.09  0 0 0 0 0.08  0 0 0 0.55 0" result="grain" />
          <feComposite in="grain" in2="SourceGraphic" operator="in" result="g" />
          <feMerge><feMergeNode in="SourceGraphic" /><feMergeNode in="g" /></feMerge>
        </filter>
        <radialGradient id={`${id}-light`} cx="50%" cy="85%" r="85%">
          <stop offset="0%" stopColor="#b9b4a6" />
          <stop offset="45%" stopColor="#77736a" />
          <stop offset="80%" stopColor="#2c2a26" />
          <stop offset="100%" stopColor="#0a0a09" />
        </radialGradient>
        <radialGradient id={`${id}-socket`} cx="50%" cy="45%" r="55%">
          <stop offset="0%" stopColor="#000" />
          <stop offset="65%" stopColor="#030303" />
          <stop offset="100%" stopColor="#24221e" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-drip`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#050404" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#050404" stopOpacity="0" />
        </linearGradient>
      </defs>
      <g filter={`url(#${id}-warp)`}>
        <g filter={`url(#${id}-skin)`}>
          {/* Long skull with hollow temples and cheeks */}
          <path d="M100 4 C150 6 170 52 166 104 C163 140 152 150 150 176 C147 214 132 268 100 276 C68 268 53 214 50 176 C48 150 37 140 34 104 C30 52 50 6 100 4 Z" fill={`url(#${id}-light)`} />
          <path d="M40 120 C52 150 58 168 56 200" stroke="#1a1916" strokeWidth="10" opacity="0.45" fill="none" />
          <path d="M160 120 C148 150 142 168 144 200" stroke="#1a1916" strokeWidth="10" opacity="0.45" fill="none" />
        </g>
        {/* Sockets: uneven, too large, bleeding down the cheeks */}
        <path d="M72 106 L78 190" stroke={`url(#${id}-drip)`} strokeWidth="7" strokeLinecap="round" />
        <path d="M131 112 L127 206" stroke={`url(#${id}-drip)`} strokeWidth="5" strokeLinecap="round" />
        <ellipse cx="70" cy="104" rx="25" ry={scream ? 34 : 29} fill={`url(#${id}-socket)`} transform="rotate(-8 70 104)" />
        <ellipse cx="133" cy="110" rx="21" ry={scream ? 37 : 32} fill={`url(#${id}-socket)`} transform="rotate(10 133 110)" />
        {/* Pinprick pupils: something is in there, looking */}
        <circle cx="73" cy="108" r="1.8" fill="#e9e3d2" />
        <circle cx="130" cy="114" r="1.4" fill="#e9e3d2" />
        {scream ? (
          <>
            <path d="M66 190 C80 180 120 178 136 192 C140 226 126 266 100 270 C74 264 60 226 66 190 Z" fill="#030202" />
            <path d="M72 194 L78 206 L84 193 L90 205 L97 191 L104 205 L110 191 L117 204 L123 192 L129 203 L132 195" stroke="#8e897b" strokeWidth="2.2" fill="none" strokeLinejoin="bevel" />
            <path d="M74 252 L82 240 L90 254 L100 238 L110 255 L118 241 L126 251" stroke="#6c685d" strokeWidth="2" fill="none" strokeLinejoin="bevel" />
          </>
        ) : (
          <>
            <path d="M48 208 C70 214 84 206 100 210 C118 214 134 204 152 196" stroke="#060505" strokeWidth="5" fill="none" strokeLinecap="round" />
            <path d="M58 210 C80 222 122 222 144 202" stroke="#060505" strokeWidth="2" fill="none" opacity="0.7" />
          </>
        )}
        <path d="M100 26 L92 58 L101 78 L95 96" stroke="#25231f" strokeWidth="1.4" fill="none" opacity="0.8" />
        <path d="M150 140 L160 170 L155 186" stroke="#25231f" strokeWidth="1.1" fill="none" opacity="0.6" />
      </g>
    </svg>
  );
}
