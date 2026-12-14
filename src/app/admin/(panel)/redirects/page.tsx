import { db } from "@/lib/db";
import { pageGuard } from "../guard";
import { ActionForm } from "../orders/ActionForm";
import { deleteRedirect, saveRedirects } from "../../redirectActions";

export const metadata = { title: "Redirects" };

export default async function AdminRedirects() {
  await pageGuard("settings");
  const rows = await db.redirect.findMany({ orderBy: [{ hits: "desc" }, { fromPath: "asc" }], take: 1000 });
  const total = await db.redirect.count();

  return (
    <div className="grid gap-5">
      <div>
        <h1 className="text-2xl font-bold">Redirects from the old store</h1>
        <p className="max-w-3xl text-sm text-ink-soft">
          When the store moves to this site, old links (Google results, WhatsApp shares, bookmarks) keep working.
          Old addresses under <code>/products/…</code>, <code>/collections/…</code> and <code>/blogs/…</code> already go to the product, category or recipe
          with the same name here. Add a line below when the name changed, and for old <code>/pages/…</code> addresses (about us, contact…). Addresses outside these four folders can&rsquo;t be redirected here. They use a
          permanent (301) redirect, so Google moves the old page&apos;s ranking to the new one.
        </p>
      </div>

      <section className="card grid gap-3 p-5">
        <h2 className="font-bold">Add or update redirects</h2>
        <ActionForm action={saveRedirects} submitLabel="Save redirects">
          <label htmlFor="rd-lines" className="text-sm">One per line: old address, new address. Full links or paths both work.</label>
          <textarea id="rd-lines" name="lines" rows={6} className="input font-mono text-xs" placeholder={"/products/ragi-noodles-200g, /p/ragi-noodles\nhttps://oldstore.com/pages/about-us, /pages/about"} />
          <label className="text-sm">
            Or upload a CSV with two columns (old, new):{" "}
            <input type="file" name="file" accept=".csv,.txt,text/csv,text/plain" className="text-sm" />
          </label>
        </ActionForm>
      </section>

      <section className="grid gap-2">
        <h2 className="text-lg font-bold">Saved redirects ({total})</h2>
        {rows.length === 0 ? (
          <p className="card p-5 text-sm text-ink-soft">None yet.</p>
        ) : (
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-ink-soft">
                <tr><th className="p-3">Old address</th><th className="p-3">Goes to</th><th className="p-3 text-right">Used</th><th className="p-3"><span className="sr-only">Delete</span></th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="p-3 font-mono text-xs break-all">{r.fromPath}</td>
                    <td className="p-3 font-mono text-xs break-all"><a href={r.toPath} target="_blank" className="underline">{r.toPath}</a></td>
                    <td className="p-3 text-right tnum">{r.hits}{r.lastHitAt && <span className="block text-xs text-ink-faint">{r.lastHitAt.toLocaleDateString("en-IN")}</span>}</td>
                    <td className="p-3 text-right">
                      <form action={deleteRedirect}><input type="hidden" name="id" value={r.id} /><button className="btn-ghost px-3 py-1 text-red-700" aria-label={`Delete redirect from ${r.fromPath}`}>Delete</button></form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
