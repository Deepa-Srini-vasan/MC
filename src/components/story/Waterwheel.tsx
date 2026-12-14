/** The castle's millet mill: a wooden waterwheel with brass gears. It turns as you scroll. */
export function Waterwheel({ className = "" }: { className?: string }) {
  const paddles = Array.from({ length: 16 }, (_, i) => (i * 360) / 16);
  const spokes = Array.from({ length: 8 }, (_, i) => (i * 360) / 8);
  const gearTeeth = (n: number) => Array.from({ length: n }, (_, i) => (i * 360) / n);
  return (
    <svg viewBox="0 0 520 520" className={className} role="img" aria-label="The castle’s millet mill: a big wooden waterwheel and brass gears">
      <defs>
        <radialGradient id="wwGlow" cx=".5" cy=".5" r=".5">
          <stop offset="0" stopColor="#f7cc6a" stopOpacity=".45" />
          <stop offset="1" stopColor="#f7cc6a" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="wwWood" x1="0" x2="1">
          <stop offset="0" stopColor="#8a5a2f" />
          <stop offset="1" stopColor="#5e3b1d" />
        </linearGradient>
        <linearGradient id="wwBrass" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#f2c96b" />
          <stop offset="1" stopColor="#a8741c" />
        </linearGradient>
      </defs>
      <circle cx="300" cy="250" r="250" fill="url(#wwGlow)" />
      {/* small brass gears (turn the other way via the same scroll timeline, reversed) */}
      <g style={{ transformOrigin: "110px 400px", transformBox: "view-box" }} className="wheel-turn [animation-direction:reverse]">
        {gearTeeth(12).map((a) => <rect key={a} x="102" y="330" width="16" height="22" rx="3" fill="url(#wwBrass)" transform={`rotate(${a} 110 400)`} />)}
        <circle cx="110" cy="400" r="56" fill="url(#wwBrass)" stroke="#6b4a12" strokeWidth="4" />
        <circle cx="110" cy="400" r="16" fill="#5e3b1d" />
      </g>
      <g style={{ transformOrigin: "190px 470px", transformBox: "view-box" }} className="wheel-turn">
        {gearTeeth(10).map((a) => <rect key={a} x="184" y="428" width="12" height="16" rx="2" fill="url(#wwBrass)" transform={`rotate(${a} 190 470)`} />)}
        <circle cx="190" cy="470" r="34" fill="url(#wwBrass)" stroke="#6b4a12" strokeWidth="3" />
      </g>
      {/* the waterwheel */}
      <g style={{ transformOrigin: "300px 250px", transformBox: "view-box" }} className="wheel-turn">
        {paddles.map((a) => <rect key={a} x="286" y="34" width="28" height="62" rx="4" fill="#7a4e27" stroke="#3f2711" strokeWidth="3" transform={`rotate(${a} 300 250)`} />)}
        <circle cx="300" cy="250" r="180" fill="none" stroke="url(#wwWood)" strokeWidth="22" />
        <circle cx="300" cy="250" r="138" fill="none" stroke="#6a4322" strokeWidth="8" />
        {spokes.map((a) => <rect key={a} x="292" y="76" width="16" height="174" rx="5" fill="url(#wwWood)" transform={`rotate(${a} 300 250)`} />)}
        <circle cx="300" cy="250" r="34" fill="url(#wwBrass)" stroke="#6b4a12" strokeWidth="5" />
        <circle cx="300" cy="250" r="10" fill="#3f2711" />
      </g>
      {/* millet grains spilling into a sack */}
      <path d="M40 470 q30 -60 70 -10 q20 30 -10 50 h-50 q-25 -10 -10 -40z" fill="#c9a36a" stroke="#6e4a22" strokeWidth="3" />
      {Array.from({ length: 14 }, (_, i) => <circle key={i} cx={58 + (i % 5) * 9} cy={462 - Math.floor(i / 5) * 8} r="4" fill="#f2c95b" />)}
    </svg>
  );
}
