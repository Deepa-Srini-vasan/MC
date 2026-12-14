/** Order tag colours and priority labels. No database imports: safe for client components (pack station). */

/** Pill colours (literal class names so Tailwind keeps them). */
export const TAG_COLORS: Record<string, { label: string; cls: string }> = {
  grey: { label: "Grey", cls: "bg-gray-100 text-ink" },
  green: { label: "Green", cls: "bg-leaf-100 text-leaf-800" },
  gold: { label: "Gold", cls: "bg-grain-100 text-grain-700" },
  blue: { label: "Blue", cls: "bg-sky-200 text-ink" },
  pink: { label: "Pink", cls: "bg-candy-100 text-ink" },
  mint: { label: "Mint", cls: "bg-mint-100 text-ink" },
  purple: { label: "Purple", cls: "bg-lilac-100 text-ink" },
  red: { label: "Red", cls: "bg-red-100 text-red-800" },
};
export const tagClass = (color: string) => (TAG_COLORS[color] ?? TAG_COLORS.grey).cls;

export const PRIORITY_LABEL: Record<number, string> = { 0: "Normal", 1: "High", 2: "Urgent" };
export const isPriority = (n: number) => n === 0 || n === 1 || n === 2;
