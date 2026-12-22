import Link from "next/link";
import { db } from "@/lib/core/db";
import { pageGuard } from "../../guard";
import { AUTO_TAGS, TAG_COLORS, tagClass } from "@/lib/orders/orderTags";
import { getSettings } from "@/lib/core/settings";
import { deleteOrderTag, saveOrderTag } from "../../../orderTagActions";

export const metadata = { title: "Order tags" };

export default async function OrderTagsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await pageGuard("orders");
  const sp = await searchParams;
  const notice = typeof sp.notice === "string" ? sp.notice.slice(0, 300) : null;
  const canEdit = ["ADMIN", "MANAGER"].includes(me.role);
  const [tags, s] = await Promise.all([
    db.orderTag.findMany({ orderBy: [{ auto: "asc" }, { name: "asc" }], include: { _count: { select: { orders: true } } } }),
    getSettings(),
  ]);
  const colorSelect = (idp: string, value: string) => (
    <select id={idp} name="color" defaultValue={value} className="input">
      {Object.entries(TAG_COLORS).map(([k, c]) => <option key={k} value={k}>{c.label}</option>)}
    </select>
  );
  return (
    <div className="grid max-w-3xl gap-5">
      <div>
        <Link href="/admin/orders" className="text-sm text-ink-soft hover:underline">← Orders</Link>
        <h1 className="page-title">Order tags</h1>
        <p className="text-sm text-ink-soft">
          Labels for orders, e.g. “Fragile” or “Call before delivery”. Add them on the order page or in bulk from the orders list, and filter the list by tag.
          Automatic tags are added when an order is placed ({s.orderAutoTagsOn === 1 ? "on" : "off"}; change it in <Link href="/admin/settings" className="underline">Settings</Link>).
        </p>
      </div>
      {notice && <p role="status" className="rounded-lg border border-leaf-200 bg-leaf-50 px-4 py-3 text-sm text-leaf-800">{notice}</p>}

      {canEdit && (
        <form action={saveOrderTag} className="card grid gap-3 p-4 sm:grid-cols-[1fr_160px_auto] sm:items-end" aria-label="Add a tag">
          <div><label htmlFor="nt-name" className="label">New tag</label><input id="nt-name" name="name" className="input" required minLength={2} maxLength={30} placeholder="e.g. Call before delivery" /></div>
          <div><label htmlFor="nt-color" className="label">Colour</label>{colorSelect("nt-color", "grey")}</div>
          <button className="btn-primary">Add tag</button>
        </form>
      )}

      <section className="card divide-y divide-line">
        {tags.length === 0 && <p className="p-5 text-sm text-ink-soft">No tags yet. Automatic tags appear here after the next order.</p>}
        {tags.map((t) => {
          const auto = t.auto && t.auto in AUTO_TAGS ? AUTO_TAGS[t.auto as keyof typeof AUTO_TAGS] : null;
          return (
            <div key={t.id} className="grid gap-2 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`pill ${tagClass(t.color)}`}>{t.name}</span>
                <Link href={`/admin/orders?tag=${t.id}`} className="text-sm text-leaf-700 hover:underline">{t._count.orders} order{t._count.orders === 1 ? "" : "s"}</Link>
                {auto && <span className="text-xs text-ink-faint">Automatic · {auto.hint}</span>}
              </div>
              {canEdit && (
                <div className="flex flex-wrap items-end gap-2">
                  <form action={saveOrderTag} className="flex flex-1 flex-wrap items-end gap-2">
                    <input type="hidden" name="tagId" value={t.id} />
                    <div className="min-w-[160px] flex-1"><label htmlFor={`n-${t.id}`} className="sr-only">Name</label><input id={`n-${t.id}`} name="name" defaultValue={t.name} className="input" required minLength={2} maxLength={30} /></div>
                    <div className="w-32"><label htmlFor={`c-${t.id}`} className="sr-only">Colour</label>{colorSelect(`c-${t.id}`, t.color)}</div>
                    <button className="btn-ghost px-3">Save</button>
                  </form>
                  {!t.auto && (
                    <form action={deleteOrderTag}>
                      <input type="hidden" name="tagId" value={t.id} />
                      <button className="btn-ghost px-3 text-red-700" aria-label={`Delete tag ${t.name}`}>Delete</button>
                    </form>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </section>
      {!canEdit && <p className="text-sm text-ink-soft">Only admins and managers can add, rename or delete tags.</p>}
    </div>
  );
}
