/**
 * Sub-categories (pure rules; tested by src/lib/catalog/categoryTree.test.ts). Categories are two levels deep:
 * a main category (parentId null) and sub-categories under it. A main category's page, offers, build-a-box
 * rules, product attributes and customer segments cover its sub-categories' products too.
 */

export type TreeCat = { id: string; parentId: string | null; sortOrder: number; name: string };

const byOrder = (a: TreeCat, b: TreeCat) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);

/** Main categories in order, each followed by its sub-categories in order (admin lists and pickers). */
export function treeOrder<T extends TreeCat>(cats: T[]): (T & { depth: 0 | 1 })[] {
  const ids = new Set(cats.map((c) => c.id));
  // A sub-category whose parent is missing is shown as a main one rather than lost.
  const tops = cats.filter((c) => !c.parentId || !ids.has(c.parentId)).sort(byOrder);
  return tops.flatMap((t) => [{ ...t, depth: 0 as const }, ...cats.filter((c) => c.parentId === t.id).sort(byOrder).map((c) => ({ ...c, depth: 1 as const }))]);
}

export const childrenOf = <T extends TreeCat>(id: string, cats: T[]) => cats.filter((c) => c.parentId === id).sort(byOrder);

/** The ids plus every sub-category under them (no duplicates). */
export function expandIds(ids: string[], cats: Pick<TreeCat, "id" | "parentId">[]): string[] {
  const set = new Set(ids);
  for (const c of cats) if (c.parentId && set.has(c.parentId)) set.add(c.id);
  return [...set];
}

/** [main, sub] for a sub-category, [main] for a main one (breadcrumbs). */
export function trail<T extends Pick<TreeCat, "id" | "parentId">>(id: string, cats: T[]): T[] {
  const c = cats.find((x) => x.id === id);
  if (!c) return [];
  const p = c.parentId ? cats.find((x) => x.id === c.parentId) : undefined;
  return p ? [p, c] : [c];
}

/** Why `parentId` can't be the parent of category `id` (null = fine). `id` is null for a new category. */
export function parentProblem(id: string | null, parentId: string | null, cats: Pick<TreeCat, "id" | "parentId" | "name">[]): string | null {
  if (!parentId) return null;
  if (parentId === id) return "A category can't be inside itself.";
  const parent = cats.find((c) => c.id === parentId);
  if (!parent) return "That main category no longer exists. Reload the page.";
  if (parent.parentId) return `${parent.name} is already a sub-category. Sub-categories go one level deep: choose a main category.`;
  if (id && cats.some((c) => c.parentId === id)) return "This category has its own sub-categories, so it can't go inside another. Move them out first.";
  return null;
}
