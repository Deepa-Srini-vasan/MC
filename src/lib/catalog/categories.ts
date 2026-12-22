import { cache } from "react";
import { db } from "@/lib/core/db";
import { expandIds } from "@/lib/catalog/categoryTree";

export * from "@/lib/catalog/categoryTree";

/** Every category's id and parent (small table; once per request). */
export const categoryLinks = cache(() => db.category.findMany({ select: { id: true, parentId: true } }));

/** Comma-separated category ids → the same plus their sub-categories (offers, build-a-box rules). */
export async function expandCategoryList(csv: string): Promise<string> {
  const ids = csv.split(",").map((s) => s.trim()).filter(Boolean);
  if (!ids.length) return csv;
  return expandIds(ids, await categoryLinks()).join(",");
}
