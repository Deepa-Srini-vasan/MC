import { db } from "@/lib/core/db";
import { homeState } from "@/lib/finance/tax";
import { reorderSuggestions, variantOptions } from "@/lib/inventory/purchasing";

/** Everything the PO editor needs: suppliers, pack sizes with last cost, and reorder suggestions. */
export async function editorData(opts: { includeSupplierId?: string; includeVariantIds?: string[] } = {}) {
  const [suppliers, variants, suggestions] = await Promise.all([
    db.supplier.findMany({
      where: { OR: [{ isActive: true }, ...(opts.includeSupplierId ? [{ id: opts.includeSupplierId }] : [])] },
      orderBy: { name: "asc" },
      select: { id: true, name: true, state: true, paymentDays: true },
    }),
    variantOptions(opts.includeVariantIds),
    reorderSuggestions(),
  ]);
  return { suppliers, variants, suggestions, homeState: homeState() };
}
