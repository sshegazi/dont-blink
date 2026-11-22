import { useId } from 'react';

/**
 * Original creature designs, drawn in code. They stay mostly in darkness on purpose: a shape you can
 * almost make out is scarier than a detailed drawing. A thin, wet-looking rim light (pale green,
 * from the city's neon) traces their edges, so the wrong anatomy reads even in the dark: limbs too
 * long, joints bending the wrong way, heads hanging where they should not. Detail only arrives in
 * the creature that comes at the player (the crawl and the leap), which uses photoreal art from
 * public/assets/dont-blink/monsters: up close, drawn shapes look like cartoons.
 */

function Rim({ id, from = 'left' }: { id: string; from?: 'left' | 'right' }) {
  return (
    <linearGradient id={id} x1={from === 'left' ? '0' : '1'} x2={from === 'left' ? '1' : '0'} y1="0" y2="0.3">
      <stop offset="0%" stopColor="#e2f0da" stopOpacity="0.95" />
      <stop offset="35%" stopColor="#a9c99a" stopOpacity="0.45" />
      <stop offset="60%" stopColor="#a9c99a" stopOpacity="0" />
    </linearGradient>
  );
}

/**
 * Something very tall and starved, bent forward so far that its head hangs at the height of its
 * chest. The arms reach the ground and end in hooked fingers.
 */
export function TallFigure({ className = '' }: { className?: string }) {
  const id = useId().replace(/:/g, '');
  const body =
    'M92 70 Q110 60 118 78 Q126 98 120 124 L126 150 Q132 210 124 260 L130 412 L116 412 L110 290 L100 270 L96 412 L82 412 L84 300 ' +
    'Q78 250 80 200 Q74 160 70 130 Q60 110 64 92 Q72 74 92 70 Z';
  const head = 'M58 128 Q44 120 42 140 Q40 168 52 182 Q64 190 70 172 Q74 152 66 136 Z';
  const armL = 'M70 104 Q40 150 36 230 Q34 300 30 352 L24 386 M30 352 L18 380 M30 352 L32 388 M30 352 L40 382';
  const armR = 'M118 100 Q140 150 146 236 Q150 310 148 360 L140 394 M148 360 L152 396 M148 360 L160 388';
  return (
    <svg className={className} viewBox="0 0 180 420" aria-hidden="true">
      <defs>
        <filter id={`${id}b`} x="-20%" y="-5%" width="140%" height="110%"><feGaussianBlur stdDeviation="1.2" /></filter>
        <Rim id={`${id}r`} />
      </defs>
      <g filter={`url(#${id}b)`}>
        <path d={body} fill="#020202" />
        <path d={head} fill="#020202" />
        <path d={armL} fill="none" stroke="#020202" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
        <path d={armR} fill="none" stroke="#020202" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" />
        {/* thin neck hanging from the shoulders down to the head */}
        <path d="M72 108 Q60 116 60 132" fill="none" stroke="#020202" strokeWidth="9" strokeLinecap="round" />
      </g>
      {/* wet rim light: spine, skull, the long arm, ribs */}
      <g fill="none" stroke={`url(#${id}r)`} strokeLinecap="round">
        <path d={body} strokeWidth="1.4" />
        <path d={head} strokeWidth="1.6" />
        <path d={armL} strokeWidth="1.3" />
        <path d="M84 120 Q96 126 108 122 M84 134 Q96 140 110 136 M86 148 Q98 154 112 150" strokeWidth="0.9" />
      </g>
      <circle cx="51" cy="160" r="1.6" fill="#e8e2c8" opacity="0.8" />
    </svg>
  );
}

/** Eyes in the dark: pale, uneven, set too far apart, and one sits lower than the other. */
export function DarkEyes({ className = '' }: { className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg className={className} viewBox="0 0 120 44" aria-hidden="true">
      <defs>
        <radialGradient id={`${id}g`}><stop offset="0%" stopColor="#f1ead0" stopOpacity="0.9" /><stop offset="100%" stopColor="#f1ead0" stopOpacity="0" /></radialGradient>
      </defs>
      <circle cx="24" cy="18" r="15" fill={`url(#${id}g)`} opacity="0.45" />
      <circle cx="98" cy="26" r="12" fill={`url(#${id}g)`} opacity="0.4" />
      <ellipse className="de-eye" cx="24" cy="18" rx="7.5" ry="4.4" fill="#e9e0c4" />
      <ellipse className="de-eye" cx="98" cy="26" rx="6" ry="3.4" fill="#e9e0c4" />
      <circle cx="25.5" cy="18" r="2.6" fill="#0a0503" />
      <circle cx="96.5" cy="26" r="2.2" fill="#0a0503" />
    </svg>
  );
}
