import { db } from "@/lib/core/db";
import { visibleProductWhere } from "@/lib/catalog/catalog";
import { splitList } from "@/lib/content/articles";

/** Products that can be linked: everything live on the store, plus any already linked (even if hidden since). */
export async function linkableProducts(linked: string = "") {
  const ids = splitList(linked);
  return db.product.findMany({
    where: { OR: [visibleProductWhere(), ...(ids.length ? [{ id: { in: ids } }] : [])] },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
}
