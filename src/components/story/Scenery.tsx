/**
 * Original storybook scenery (clouds, sun, sparkles, hills, waves) drawn as inline SVG.
 * Decorative only: everything is aria-hidden. Sparkle and Bunting carry .story-ornament, which the
 * classic store theme hides.
 */

export function Cloud({ className = "", tone = "#ffffff" }: { className?: string; tone?: string }) {
  return (
    <svg viewBox="0 0 120 60" className={className} aria-hidden fill={tone}>
      <ellipse cx="38" cy="38" rx="28" ry="20" />
      <ellipse cx="64" cy="28" rx="26" ry="24" />
      <ellipse cx="90" cy="40" rx="24" ry="17" />
      <rect x="20" y="38" width="86" height="20" rx="10" />
    </svg>
  );
}

export function Sparkle({ className = "", color = "#ffc22e" }: { className?: string; color?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`story-ornament ${className}`} aria-hidden fill={color}>
      <path d="M12 0c.9 6.3 2.7 8.6 9 10.2v1.6c-6.3 1.6-8.1 3.9-9 10.2h-.1C11 15.7 9.2 13.4 3 11.8v-1.6C9.2 8.6 11 6.3 11.9 0z" />
    </svg>
  );
}

export function Sun({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 120" className={className} aria-hidden>
      <g stroke="#ffc22e" strokeWidth="6" strokeLinecap="round">
        {Array.from({ length: 12 }, (_, i) => {
          const a = (i * Math.PI) / 6;
          return <line key={i} x1={60 + Math.cos(a) * 38} y1={60 + Math.sin(a) * 38} x2={60 + Math.cos(a) * 52} y2={60 + Math.sin(a) * 52} />;
        })}
      </g>
      <circle cx="60" cy="60" r="30" fill="#ffd95a" stroke="#ffc22e" strokeWidth="4" />
      <circle cx="50" cy="56" r="3" fill="#7a4a00" />
      <circle cx="70" cy="56" r="3" fill="#7a4a00" />
      <path d="M49 67c6 6 16 6 22 0" stroke="#7a4a00" strokeWidth="3.5" strokeLinecap="round" fill="none" />
      <circle cx="43" cy="64" r="4" fill="#ff86b0" opacity=".6" />
      <circle cx="77" cy="64" r="4" fill="#ff86b0" opacity=".6" />
    </svg>
  );
}

/** Rolling hills that sit at the bottom of a scene. */
export function Hills({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 1440 160" preserveAspectRatio="none" className={className} aria-hidden>
      <path d="M0 90C180 30 360 30 540 80s360 70 540 20 270-60 360-40v100H0z" fill="#b7e6a0" />
      <path d="M0 120c240-50 420-40 640 0s420 40 800-20v60H0z" fill="#5fbf45" />
    </svg>
  );
}

/** Wavy edge between sections. `flip` turns it upside down. */
export function Wave({ className = "", color, flip = false }: { className?: string; color: string; flip?: boolean }) {
  return (
    <svg viewBox="0 0 1440 60" preserveAspectRatio="none" className={`block w-full ${flip ? "rotate-180" : ""} ${className}`} aria-hidden>
      <path d="M0 30c120-30 240-30 360 0s240 30 360 0 240-30 360 0 240 30 360 0v30H0z" fill={color} />
    </svg>
  );
}

/** Festival bunting (green, gold and red flags, as strung across the valley in the artwork). */
export function Bunting({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`story-ornament block h-7 w-full bg-[url('/brand/bunting.webp')] bg-[length:auto_100%] bg-[position:center_top] bg-repeat-x ${className}`} />;
}
