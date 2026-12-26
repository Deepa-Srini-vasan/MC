import { getStoreContent, LEGAL_ENTITY } from "@/lib/content/storeContent";
import { db } from "@/lib/core/db";

/** Reads ?ids=a,b,c (or repeated ?ids=a&ids=b, or ?id=a), keeping the order given. Max 100. */
export function parseIds(sp: Record<string, string | string[] | undefined>) {
  const raw = [sp.ids, sp.id].flat().filter((v): v is string => typeof v === "string");
  return [...new Set(raw.flatMap((v) => v.split(",")).map((v) => v.trim()).filter(Boolean))].slice(0, 100);
}

export async function ordersForPrint(ids: string[]) {
  const rows = await db.order.findMany({
    where: { id: { in: ids } },
    include: {
      business: { select: { businessName: true } },
      items: { include: { variant: { select: { weightGrams: true, product: { select: { imageUrl: true, imageColor: true } } } }, allocations: { include: { batch: true } } } },
      tags: { orderBy: { createdAt: "asc" }, select: { tag: { select: { id: true, name: true } } } },
    },
  });
  const byId = new Map(rows.map((o) => [o.id, o]));
  return ids.map((id) => byId.get(id)).filter((o): o is (typeof rows)[number] => !!o);
}

export const BRAND = "Nutri Foodzee";

/** Sender on labels and packing slips: the address saved in Admin → Store info & banner. */
export async function fromAddress() {
  return { name: LEGAL_ENTITY, address: (await getStoreContent()).address };
}
