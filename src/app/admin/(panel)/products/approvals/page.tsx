import Link from "next/link";
import { currentUser } from "@/lib/auth/auth";
import { getSettings } from "@/lib/core/settings";
import { db } from "@/lib/core/db";
import { PROVIDER_LABEL, watchUrl, type VideoProvider } from "@/lib/catalog/productVideoRules";
import { pageGuard } from "../../guard";
import { ChangeRequestCard } from "../ChangeRequestCard";
import { categoryNames, loadChangeRows } from "../changeRows";

export const metadata = { title: "Product approvals" };

export default async function Approvals() {
  await pageGuard("products");
  const [me, settings, pending, recent, categories] = await Promise.all([
    currentUser(),
    getSettings(),
    loadChangeRows({ status: "PENDING" }),
    loadChangeRows({ status: { not: "PENDING" } }, 30),
    categoryNames(),
  ]);
  const videos = await db.productVideo.findMany({ where: { approved: false }, orderBy: { createdAt: "asc" }, include: { product: { select: { id: true, name: true } } } });
  const isAdmin = me?.role === "ADMIN";
  return (
    <div className="grid max-w-4xl gap-6">
      <div>
        <Link href="/admin/products" className="text-sm text-ink-soft hover:underline">← Products</Link>
        <h1 className="page-title">Product approvals</h1>
        <p className="mt-1 text-sm text-ink-soft">
          {settings.productApprovalOn
            ? "Product approval is on. Managers' changes to live products, new products going live and live price changes wait here until an admin approves them."
            : "Product approval is off, so changes go live straight away. Switch it on in Settings → “Product approval”."}
          {" "}{isAdmin ? "Approve to put the change live, or reject with a short reason." : "Only admins can approve or reject. You can withdraw your own requests."}
        </p>
      </div>
      <section aria-labelledby="p-h" className="grid gap-3">
        <h2 id="p-h" className="font-bold">Waiting ({pending.length})</h2>
        {pending.length === 0 ? <p className="text-sm text-ink-soft">Nothing is waiting for approval.</p> : pending.map((c) => <ChangeRequestCard key={c.id} c={c} me={me?.phone ?? ""} isAdmin={isAdmin} categories={categories} />)}
      </section>
      {videos.length > 0 && (
        <section aria-labelledby="v-h" className="card grid gap-2 p-5 text-sm">
          <h2 id="v-h" className="font-bold">Videos waiting ({videos.length})</h2>
          <p className="text-ink-soft">Watch each one, then approve or turn it down on the product&rsquo;s page (Videos).</p>
          <ul className="grid gap-1">
            {videos.map((v) => (
              <li key={v.id}>
                <Link href={`/admin/products/${v.product.id}#vid-h`} className="font-semibold text-leaf-700 underline">{v.product.name}</Link>
                {" · "}<a href={watchUrl({ provider: v.provider as VideoProvider, ref: v.ref })} target="_blank" rel="noopener noreferrer" className="underline">{v.title}</a>
                <span className="text-ink-soft"> · {PROVIDER_LABEL[v.provider as VideoProvider]} · added by {v.addedBy}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {recent.length > 0 && (
        <details className="grid gap-3">
          <summary className="cursor-pointer font-bold">Recently decided ({recent.length})</summary>
          <div className="mt-3 grid gap-3">{recent.map((c) => <ChangeRequestCard key={c.id} c={c} me={me?.phone ?? ""} isAdmin={isAdmin} categories={categories} />)}</div>
        </details>
      )}
    </div>
  );
}
