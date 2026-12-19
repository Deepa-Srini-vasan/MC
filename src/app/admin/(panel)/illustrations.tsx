/**
 * Simple background patterns for the admin stat tiles (bars, waves, leaves). Pictures and characters
 * are client artwork, shown through ./Art.tsx.
 */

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
