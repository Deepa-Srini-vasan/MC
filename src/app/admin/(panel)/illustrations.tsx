/**
 * Illustrations for the admin (drawn for Nutri Foodzee as SVG; no third-party art).
 * Warm harvest palette: golden fields, purple accents, cheerful millet characters.
 */

/* ---------- Small pieces reused by several scenes ---------- */

function WheatStalk({ x, y, s = 1, r = 0, c = "#e9b23f" }: { x: number; y: number; s?: number; r?: number; c?: string }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`}>
      <path d="M0 0C2-30 4-60 2-92" stroke="#c99a2e" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      {Array.from({ length: 7 }, (_, i) => (
        <g key={i}>
          <ellipse cx="-5" cy={-58 - i * 6} rx="4" ry="8" fill={c} transform={`rotate(-28 -5 ${-58 - i * 6})`} />
          <ellipse cx="7" cy={-60 - i * 6} rx="4" ry="8" fill={c} transform={`rotate(28 7 ${-60 - i * 6})`} />
        </g>
      ))}
      <ellipse cx="2" cy="-100" rx="3.6" ry="8" fill={c} />
    </g>
  );
}

function Leaf({ x, y, r = 0, s = 1, c = "#7cc46a" }: { x: number; y: number; r?: number; s?: number; c?: string }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`}>
      <path d="M0 0C10-14 30-16 40-2C28 8 10 8 0 0z" fill={c} />
      <path d="M2 -1C14-4 26-4 37-2" stroke="#ffffff" strokeOpacity=".45" strokeWidth="1.5" fill="none" />
    </g>
  );
}

/* ---------- Brand mascot (sidebar logo) ---------- */

/** A round, smiling golden-millet character with a leaf: the admin logo. */
export function MascotLogo({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <defs>
        <radialGradient id="ml-body" cx="38%" cy="32%" r="75%"><stop offset="0" stopColor="#ffe08a" /><stop offset=".6" stopColor="#f7a72f" /><stop offset="1" stopColor="#e3801b" /></radialGradient>
      </defs>
      <path d="M33 12c2-6 8-9 14-8-2 6-7 9-14 8z" fill="#5fb45a" />
      <path d="M31 13c-1-4-4-7-9-7 1 4 4 7 9 7z" fill="#7dcb6b" />
      <circle cx="32" cy="36" r="22" fill="url(#ml-body)" />
      <ellipse cx="24" cy="27" rx="6" ry="4" fill="#fff" opacity=".45" />
      <circle cx="25" cy="36" r="3" fill="#4a2a12" /><circle cx="39" cy="36" r="3" fill="#4a2a12" />
      <circle cx="26" cy="35" r="1" fill="#fff" /><circle cx="40" cy="35" r="1" fill="#fff" />
      <path d="M26 43c3.5 4 8.5 4 12 0" stroke="#4a2a12" strokeWidth="2.6" fill="#d9503f" strokeLinecap="round" />
      <ellipse cx="20" cy="42" rx="3.5" ry="2.4" fill="#f27b6b" opacity=".55" /><ellipse cx="44" cy="42" rx="3.5" ry="2.4" fill="#f27b6b" opacity=".55" />
    </svg>
  );
}

/** Golden wheat bunch for the bottom of the sidebar. */
export function SidebarWheat({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 240 150" className={className} aria-hidden>
      <path d="M0 150C30 110 70 100 110 118 80 122 50 134 30 150z" fill="#2a7a18" opacity=".55" />
      <path d="M-10 150C20 120 60 96 120 112 90 118 60 132 40 150z" fill="#3a9424" opacity=".35" />
      <WheatStalk x={128} y={150} s={1.1} r={20} />
      <WheatStalk x={150} y={150} s={1.25} r={32} c="#f2c14e" />
      <WheatStalk x={172} y={150} s={1} r={44} />
      <WheatStalk x={112} y={150} s={0.9} r={6} c="#f2c14e" />
      <Leaf x={96} y={142} r={-60} s={0.9} c="#4caf35" />
    </svg>
  );
}

/* ---------- Dashboard header banner ---------- */

function Kid({ girl = false }: { girl?: boolean }) {
  const skin = girl ? "#f7cfa8" : "#f3c194";
  const hair = girl ? "#7a4321" : "#5b3318";
  const shirt = girl ? "#b08ae6" : "#f8c537";
  const grain = girl ? "#f0a23c" : "#f5d06a";
  return (
    <g>
      {/* body */}
      <path d="M-62 160c4-40 30-58 62-58s58 18 62 58z" fill={shirt} />
      {girl ? <path d="M-30 110c10 10 50 10 60 0" stroke="#ffffff" strokeWidth="5" fill="none" opacity=".6" /> : <path d="M-14 104l14 14 14-14" fill="#ffffff" opacity=".7" />}
      {/* hair back */}
      {girl ? (
        <>
          <ellipse cx="-44" cy="-4" rx="20" ry="46" fill={hair} />
          <ellipse cx="44" cy="-4" rx="20" ry="46" fill={hair} />
        </>
      ) : null}
      {/* head */}
      <circle cx="0" cy="-10" r="52" fill={skin} />
      <ellipse cx="-50" cy="-6" rx="9" ry="12" fill={skin} /><ellipse cx="50" cy="-6" rx="9" ry="12" fill={skin} />
      {/* hair front */}
      {girl ? (
        <>
          <path d="M-52-14c-4-40 22-60 52-60s56 20 52 60c-14-22-34-30-52-30s-38 8-52 30z" fill={hair} />
          <path d="M-10-62c10 14 30 22 52 24-6-16-24-28-52-24z" fill="#8f5329" opacity=".7" />
          {/* bow */}
          <g transform="translate(34 -64) rotate(18)">
            <path d="M0 0l-20-12v24z" fill="#f6c032" /><path d="M0 0l20-12v24z" fill="#f6c032" /><circle r="6" fill="#e9a91c" />
          </g>
        </>
      ) : (
        <g fill={hair}>
          {[-44, -30, -14, 2, 18, 34, 46].map((cx, i) => <circle key={i} cx={cx} cy={-52 + (i % 2) * 6} r="16" />)}
          <circle cx="-48" cy="-30" r="12" /><circle cx="48" cy="-30" r="12" />
        </g>
      )}
      {/* face */}
      <ellipse cx="-18" cy="-6" rx="10" ry="12" fill="#fff" /><ellipse cx="18" cy="-6" rx="10" ry="12" fill="#fff" />
      <circle cx="-16" cy="-4" r="7" fill="#3b2314" /><circle cx="16" cy="-4" r="7" fill="#3b2314" />
      <circle cx="-13" cy="-7" r="2.4" fill="#fff" /><circle cx="19" cy="-7" r="2.4" fill="#fff" />
      <path d={girl ? "M-14 14c6 14 22 14 28 0z" : "M-18 12c6 18 30 18 36 0z"} fill="#c9423b" />
      <path d={girl ? "M-8 20c4 4 12 4 16 0" : "M-10 22c5 5 15 5 20 0"} fill="#f08a8a" />
      <ellipse cx="-32" cy="10" rx="9" ry="6" fill="#f2877b" opacity=".5" /><ellipse cx="32" cy="10" rx="9" ry="6" fill="#f2877b" opacity=".5" />
      {/* bowl + hands */}
      <ellipse cx="0" cy="104" rx="46" ry="12" fill={grain} />
      {[-26, -12, 4, 18, 30, -4, 10].map((x, i) => <ellipse key={i} cx={x} cy={100 + (i % 3) * 3} rx="5" ry="3.5" fill="#fff3c4" opacity=".7" />)}
      <path d="M-48 104c0 30 22 46 48 46s48-16 48-46c-14 8-30 12-48 12s-34-4-48-12z" fill="#c86f2b" />
      <path d="M-40 116c6 16 20 26 40 28" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" opacity=".35" fill="none" />
      <circle cx="-48" cy="120" r="11" fill={skin} /><circle cx="48" cy="120" r="11" fill={skin} />
      {/* spoon to mouth */}
      <g transform={girl ? "translate(30 40) rotate(-40)" : "translate(-30 42) rotate(40)"}>
        <rect x="-3" y="-4" width="6" height="56" rx="3" fill="#d9c9f7" />
        <ellipse cx="0" cy="-8" rx="9" ry="7" fill="#e7dcfb" />
        <ellipse cx="0" cy="-10" rx="6" ry="3" fill={grain} />
      </g>
    </g>
  );
}

/** Two children enjoying millet bowls in a golden field with a farmhouse: the dashboard header art. */
export function FarmBanner({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 900 260" preserveAspectRatio="xMaxYMin slice" className={className} aria-hidden>
      <defs>
        <linearGradient id="fb-sky" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#fffaf0" /><stop offset="1" stopColor="#fdeccb" /></linearGradient>
        <linearGradient id="fb-field" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#f6cf63" /><stop offset="1" stopColor="#e9a83a" /></linearGradient>
        <linearGradient id="fb-hill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#c9e59a" /><stop offset="1" stopColor="#a6d27c" /></linearGradient>
        <linearGradient id="fb-fade" x1="0" x2="1"><stop offset="0" stopColor="rgb(251 246 238)" /><stop offset=".22" stopColor="rgb(251 246 238)" stopOpacity="0" /></linearGradient>
      </defs>
      <rect width="900" height="260" fill="url(#fb-sky)" />
      <circle cx="760" cy="60" r="34" fill="#fff1b8" opacity=".8" />
      {/* distant hills and trees */}
      <path d="M0 170C120 120 260 140 380 150S640 110 900 140V260H0z" fill="url(#fb-hill)" />
      {[[700, 150, 22], [728, 142, 26], [860, 146, 24], [880, 150, 18], [600, 158, 18]].map(([x, y, r], i) => (
        <g key={i}><rect x={x - 3} y={y} width="6" height="18" fill="#8a5a2b" /><circle cx={x} cy={y - r / 2} r={r} fill={i % 2 ? "#7cc46a" : "#8fd07a"} /></g>
      ))}
      {/* farmhouse */}
      <g transform="translate(770 120)">
        <rect x="0" y="22" width="78" height="50" fill="#fff4e2" />
        <path d="M-8 26L39-8 86 26z" fill="#d9573f" />
        <rect x="30" y="44" width="18" height="28" fill="#c0703d" />
        <rect x="8" y="36" width="14" height="12" fill="#9fd1f0" stroke="#fff" strokeWidth="2" />
        <rect x="56" y="36" width="14" height="12" fill="#9fd1f0" stroke="#fff" strokeWidth="2" />
        <rect x="60" y="-4" width="10" height="20" fill="#b84a36" />
      </g>
      {/* golden field rows */}
      <path d="M0 200C150 170 330 176 480 186S760 170 900 182V260H0z" fill="url(#fb-field)" />
      {Array.from({ length: 9 }, (_, i) => (
        <path key={i} d={`M${i * 110 - 40} 260C${i * 110} 222 ${i * 110 + 60} 205 ${i * 110 + 130} 196`} stroke="#d99a2f" strokeWidth="3" fill="none" opacity=".45" />
      ))}
      {/* wheat clusters */}
      {[[250, 226, 0.9, -10], [276, 230, 1.1, 6], [300, 228, 0.8, 18], [560, 232, 0.9, -12], [588, 236, 1.05, 4], [700, 236, 0.85, 10], [820, 240, 1, -6], [848, 236, 0.9, 12]].map(([x, y, s, r], i) => (
        <WheatStalk key={i} x={x} y={y} s={s} r={r} c={i % 2 ? "#f2c14e" : "#e7ab35"} />
      ))}
      {/* the children */}
      <g transform="translate(430 86) scale(.84)"><Kid /></g>
      <g transform="translate(580 90) scale(.82)"><Kid girl /></g>
      {/* soften the left edge so the title stays readable */}
      <rect width="900" height="260" fill="url(#fb-fade)" />
    </svg>
  );
}

/* ---------- Card illustrations ---------- */

/** A bowl heaped with millet, smiling and giving a thumbs up, with sparkle lines. */
export function BowlMascot({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 220 190" className={className} aria-hidden>
      <defs>
        <radialGradient id="bm-bowl" cx="40%" cy="25%" r="85%"><stop offset="0" stopColor="#ffffff" /><stop offset=".7" stopColor="#f5ece2" /><stop offset="1" stopColor="#dcc9b6" /></radialGradient>
      </defs>
      <g stroke="#f2b31f" strokeWidth="7" strokeLinecap="round">
        <path d="M40 30l10 18" /><path d="M20 62l18 6" /><path d="M72 14l2 18" />
      </g>
      <ellipse cx="116" cy="180" rx="70" ry="8" fill="#d8a64a" opacity=".3" />
      {/* heap of grains */}
      <path d="M44 92c4-34 36-56 72-56s68 22 72 56z" fill="#f3b736" />
      {Array.from({ length: 26 }, (_, i) => {
        const x = 56 + (i * 37) % 124;
        const y = 52 + ((i * 17) % 40);
        return <ellipse key={i} cx={x} cy={y} rx="6" ry="4.4" fill={i % 3 ? "#f9cf5b" : "#e89c25"} stroke="#d48a1e" strokeWidth=".8" />;
      })}
      {/* bowl */}
      <path d="M36 90c0 50 36 84 80 84s80-34 80-84z" fill="url(#bm-bowl)" />
      <path d="M36 90h160" stroke="#cfa86e" strokeWidth="4" />
      <path d="M52 108c4 30 24 50 50 56" stroke="#ffffff" strokeWidth="6" strokeLinecap="round" opacity=".7" fill="none" />
      {/* face */}
      <circle cx="96" cy="124" r="6" fill="#3d2414" /><circle cx="136" cy="124" r="6" fill="#3d2414" />
      <circle cx="98" cy="122" r="2" fill="#fff" /><circle cx="138" cy="122" r="2" fill="#fff" />
      <path d="M104 138c6 9 18 9 24 0z" fill="#c9423b" />
      <ellipse cx="82" cy="138" rx="9" ry="5.5" fill="#f2877b" opacity=".55" /><ellipse cx="150" cy="138" rx="9" ry="5.5" fill="#f2877b" opacity=".55" />
      {/* thumbs up */}
      <g transform="translate(192 122)">
        <rect x="-10" y="0" width="26" height="28" rx="9" fill="#f7d3b0" stroke="#d9a77e" strokeWidth="1.6" />
        <rect x="-4" y="-22" width="11" height="26" rx="5.5" fill="#f7d3b0" stroke="#d9a77e" strokeWidth="1.6" />
      </g>
    </svg>
  );
}

/** Older name kept for the login page. */
export const GreetingBowl = BowlMascot;

/** A clipboard with ticked items next to a bowl of millet and leaves, for the "Don't forget" card. */
export function ClipboardBowl({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 220 180" className={className} aria-hidden>
      <ellipse cx="116" cy="172" rx="86" ry="7" fill="#7b4fc0" opacity=".18" />
      <g transform="rotate(8 130 80)">
        <rect x="84" y="12" width="104" height="138" rx="12" fill="#e8a649" />
        <rect x="92" y="22" width="88" height="122" rx="6" fill="#fffdf6" />
        <rect x="116" y="4" width="40" height="18" rx="6" fill="#8a5a2b" />
        {[0, 1, 2, 3].map((i) => (
          <g key={i} transform={`translate(102 ${44 + i * 24})`}>
            <rect width="14" height="14" rx="3" fill="#e6f3dd" stroke="#8fca70" strokeWidth="1.5" />
            {i < 3 && <path d="M3 7l3 3 6-7" stroke="#1b7a05" strokeWidth="2.6" fill="none" strokeLinecap="round" />}
            <rect x="22" y="3" width="44" height="4" rx="2" fill="#cfe6c1" /><rect x="22" y="9" width="30" height="3" rx="1.5" fill="#e6f1dd" />
          </g>
        ))}
      </g>
      <Leaf x={30} y={146} r={-70} s={1.3} />
      <Leaf x={46} y={150} r={-30} s={1.1} c="#5fb45a" />
      <Leaf x={196} y={156} r={-110} s={1} c="#8fd07a" />
      <path d="M34 136c0 22 18 36 40 36s40-14 40-36z" fill="#b8642a" />
      <ellipse cx="74" cy="136" rx="40" ry="10" fill="#f7e7c3" />
      {Array.from({ length: 10 }, (_, i) => <circle key={i} cx={44 + i * 6.5} cy={132 + (i % 3) * 2} r="3" fill="#fffaf0" stroke="#e6d3a5" strokeWidth=".6" />)}
    </svg>
  );
}

/** Rolling golden fields with a young sprout, for the encouragement card (fills the card's bottom). */
export function FieldScene({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 440 170" preserveAspectRatio="xMidYMax slice" className={className} aria-hidden>
      <defs>
        <linearGradient id="fs-gold" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#f6cf63" /><stop offset="1" stopColor="#e7a43a" /></linearGradient>
        <linearGradient id="fs-green" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#bfe39a" /><stop offset="1" stopColor="#8fcb72" /></linearGradient>
      </defs>
      <path d="M0 120C80 96 170 104 240 110S380 92 440 100V170H0z" fill="url(#fs-green)" />
      {[[330, 92, 16], [352, 88, 20], [374, 94, 14]].map(([x, y, r], i) => <g key={i}><rect x={x - 2} y={y} width="4" height="12" fill="#8a5a2b" /><circle cx={x} cy={y - r / 2} r={r} fill="#7cc46a" /></g>)}
      <path d="M0 140C100 118 210 124 300 132S400 124 440 128V170H0z" fill="url(#fs-gold)" />
      {Array.from({ length: 7 }, (_, i) => <path key={i} d={`M${i * 70 - 20} 170C${i * 70 + 10} 150 ${i * 70 + 40} 140 ${i * 70 + 90} 134`} stroke="#d4952c" strokeWidth="2.5" fill="none" opacity=".45" />)}
      {[[360, 168, 0.75, 10], [384, 170, 0.9, -6], [408, 168, 0.7, 14], [20, 170, 0.8, -10]].map(([x, y, s, r], i) => <WheatStalk key={i} x={x} y={y} s={s} r={r} />)}
    </svg>
  );
}

/** A small sprout with two leaves. */
export function Sprout({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 80 80" className={className} aria-hidden>
      <ellipse cx="40" cy="72" rx="22" ry="6" fill="#a46a35" />
      <path d="M40 70V36" stroke="#4f9e4b" strokeWidth="5" strokeLinecap="round" />
      <path d="M40 44C30 26 12 26 6 34c10 12 24 14 34 10z" fill="#6cc05f" />
      <path d="M40 38C50 18 70 16 76 24 66 38 52 42 40 38z" fill="#86d270" />
    </svg>
  );
}

/* ---------- Stat tile decorations ---------- */

export function TileBars({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 110 70" className={className} aria-hidden>
      {[10, 18, 26, 34, 46, 58].map((h, i) => <rect key={i} x={6 + i * 17} y={70 - h} width="11" height={h} rx="5" fill="#86c862" opacity={0.35 + i * 0.1} />)}
    </svg>
  );
}

export function TileWaves({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 160 70" preserveAspectRatio="none" className={className} aria-hidden>
      <path d="M0 50C30 30 60 60 90 40S140 20 160 30V70H0z" fill="#f9c6a8" opacity=".55" />
      <path d="M0 60C40 44 70 66 110 52S150 44 160 48V70H0z" fill="#f6b08a" opacity=".45" />
    </svg>
  );
}

export function TileLeaves({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 110 90" className={className} aria-hidden>
      <path d="M70 90C66 60 70 40 80 20" stroke="#6cbf7a" strokeWidth="3" fill="none" />
      <path d="M76 40C58 30 44 36 40 48c14 6 28 4 36-8z" fill="#9fdc9a" />
      <path d="M80 26C92 10 106 10 110 16 102 30 90 34 80 26z" fill="#86d28a" />
      <path d="M72 62C54 56 40 62 36 74c14 5 28 2 36-12z" fill="#b5e7ad" />
      <path d="M76 52C92 42 104 46 108 54 96 62 84 62 76 52z" fill="#7cc982" />
    </svg>
  );
}
