import { code128Svg } from "@/lib/catalog/barcode";

/** Code 128 barcode with the human-readable text underneath. Server component (pure SVG). */
export function Barcode({ value, height = 48, module = 2, className = "", showText = true }: { value: string; height?: number; module?: number; className?: string; showText?: boolean }) {
  let svg: string;
  try {
    svg = code128Svg(value, { height, module });
  } catch {
    return <span className="font-mono text-xs">{value}</span>;
  }
  return (
    <span className={`inline-grid justify-items-center ${className}`}>
      {/* Generated locally from a fixed bar table, so the markup is safe to inject. */}
      <span className="block max-w-full [&>svg]:h-auto [&>svg]:max-w-full" dangerouslySetInnerHTML={{ __html: svg }} />
      {showText && <span className="font-mono text-[11px] tracking-wider">{value}</span>}
    </span>
  );
}
