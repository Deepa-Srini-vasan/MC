import type { Prisma } from "@prisma/client";
import { db, ci } from "@/lib/core/db";
import { MEDIA_LIMITS, libraryUrl, type MediaUse } from "@/lib/content/mediaRules";

export * from "@/lib/content/mediaRules";

/** One page of the library, newest first; `q` searches the title and description. */
export async function listAssets(q: string, page: number) {
  const where: Prisma.MediaAssetWhereInput = q ? { OR: [{ title: ci(q) }, { alt: ci(q) }] } : {};
  const [total, rows] = await Promise.all([
    db.mediaAsset.count({ where }),
    db.mediaAsset.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * MEDIA_LIMITS.pageSize, take: MEDIA_LIMITS.pageSize }),
  ]);
  return { total, rows };
}

/** Pictures for the "Choose from library" pickers (newest 200). */
export const pickerAssets = () =>
  db.mediaAsset.findMany({ orderBy: { createdAt: "desc" }, take: 200, select: { fileName: true, title: true, alt: true, width: true, height: true } });
export type PickerAsset = Awaited<ReturnType<typeof pickerAssets>>[number];

/** Where each picture is used: products, home and landing page sections, recipes/articles, the welcome pop-up. */
export async function usesOf(fileNames: string[]): Promise<Map<string, MediaUse[]>> {
  const out = new Map<string, MediaUse[]>(fileNames.map((f) => [f, []]));
  if (!fileNames.length) return out;
  const urls = fileNames.map(libraryUrl);
  const any = (field: string) => urls.map((u) => ({ [field]: { contains: u } }));
  const [products, sections, articles, popup] = await Promise.all([
    db.product.findMany({ where: { imageUrl: { in: urls } }, select: { id: true, name: true, imageUrl: true } }),
    db.homeSection.findMany({ where: { OR: any("config") }, select: { id: true, title: true, type: true, config: true, page: { select: { id: true, title: true } } } }),
    db.article.findMany({ where: { OR: [{ coverImage: { in: urls } }, ...any("body")] }, select: { id: true, title: true, coverImage: true, body: true } }),
    db.setting.findMany({ where: { key: "content.popup.image", value: { in: urls } }, select: { value: true } }),
  ]);
  for (const f of fileNames) {
    const u = libraryUrl(f);
    const list = out.get(f)!;
    for (const p of products) if (p.imageUrl === u) list.push({ kind: "product", label: p.name, href: `/admin/products/${p.id}` });
    for (const s of sections) if (s.config.includes(u)) {
      list.push(s.page
        ? { kind: "landing", label: `${s.page.title}: ${s.title ?? s.type}`, href: `/admin/home-page/${s.id}` }
        : { kind: "section", label: s.title ?? s.type, href: `/admin/home-page/${s.id}` });
    }
    for (const a of articles) if (a.coverImage === u || a.body.includes(u)) list.push({ kind: "article", label: a.title, href: `/admin/articles/${a.id}` });
    for (const s of popup) if (s.value === u) list.push({ kind: "popup", label: "Welcome pop-up", href: "/admin/content" });
  }
  return out;
}
