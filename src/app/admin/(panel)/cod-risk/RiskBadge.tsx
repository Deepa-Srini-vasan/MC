/** Risk score pill: green below the advance score, amber up to the block score, red at or above it. */
export function RiskBadge({ score, advance, block }: { score: number | null; advance: number; block: number }) {
  if (score == null) return <span className="text-ink-faint">—</span>;
  const tone = score >= block ? "bg-red-100 text-red-800" : score >= advance ? "bg-grain-100 text-grain-700" : "bg-leaf-100 text-leaf-800";
  const word = score >= block ? "high" : score >= advance ? "medium" : "low";
  return <span className={`pill tnum ${tone}`} title={`Risk ${word}`}>{score} <span className="sr-only">out of 100, {word} risk</span></span>;
}
