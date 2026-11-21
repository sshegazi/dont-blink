/** The ruined city behind every screen: skyline, a watcher at a window, rain, wet street. */
export function Scene() {
  return (
    <div className="scene" aria-hidden="true">
      <div className="rain rain-far" />
      <svg className="skyline" viewBox="0 0 1600 400" preserveAspectRatio="xMidYMax slice">
        <polygon
          fill="#08140d"
          points="0,400 0,200 120,200 120,150 200,150 200,230 330,230 330,130 420,120 420,200 560,200 560,110 640,110 660,170 780,170 780,140 900,140 900,210 1040,210 1040,120 1130,120 1130,190 1260,190 1260,100 1360,100 1360,170 1500,170 1500,220 1600,220 1600,400"
        />
        <polygon
          fill="#030604"
          stroke="rgba(182,255,60,0.12)"
          points="0,400 0,250 70,250 70,190 95,175 140,190 140,300 210,300 210,210 225,210 232,120 250,120 258,210 300,210 300,330 380,330 380,240 395,225 440,260 440,170 520,170 528,150 540,185 560,185 560,310 640,310 640,260 700,260 700,350 760,350 760,200 790,190 790,95 800,95 800,60 808,60 808,95 830,95 830,200 880,200 880,280 960,280 960,230 1010,215 1010,320 1090,320 1090,180 1100,180 1110,140 1150,155 1150,180 1200,180 1200,290 1290,290 1290,210 1310,210 1315,130 1340,130 1345,210 1400,210 1400,330 1480,330 1480,250 1530,240 1530,300 1600,300 1600,400"
        />
        <g fill="rgba(182,255,60,0.35)">
          <rect x="108" y="215" width="8" height="12" />
          <rect x="236" y="140" width="6" height="10" />
          <rect x="320" y="280" width="9" height="12" />
          <rect x="680" y="285" width="8" height="12" />
          <rect x="805" y="130" width="6" height="10" />
          <rect x="1030" y="250" width="9" height="12" />
          <rect x="1220" y="215" width="8" height="12" />
          <rect x="1420" y="250" width="8" height="12" />
        </g>
        <g fill="rgba(224,54,44,0.6)">
          <rect x="590" y="215" width="7" height="11" />
          <rect x="1325" y="160" width="6" height="10" />
        </g>
        <rect x="466" y="222" width="36" height="44" fill="#0d1410" />
        <g className="eyes">
          <ellipse cx="477" cy="243" rx="8" ry="5" fill="rgba(224,54,44,0.25)" />
          <ellipse cx="491" cy="243" rx="8" ry="5" fill="rgba(224,54,44,0.25)" />
          <ellipse cx="477" cy="243" rx="4.2" ry="2.4" fill="#ff3b30" />
          <ellipse cx="491" cy="243" rx="4.2" ry="2.4" fill="#ff3b30" />
        </g>
        <circle className="beacon" cx="804" cy="55" r="3" fill="#e0362c" />
      </svg>
      <div className="ground" />
      <div className="rain rain-near" />
    </div>
  );
}

