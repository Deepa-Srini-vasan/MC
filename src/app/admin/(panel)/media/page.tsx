import Link from "next/link";
import { MEDIA_LIMITS, formatBytes, libraryUrl, listAssets, usageSummary, usesOf } from "@/lib/content/media";
import { pageGuard } from "../guard";
import { ActionForm } from "../products/ActionForm";
import { deleteMedia, saveMedia, uploadMedia } from "../../mediaActions";

export const metadata = { title: "Media library" };

export default async function MediaLibrary({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await pageGuard("products");
  const sp = await searchParams;
  const q = (typeof sp.q === "string" ? sp.q : "").trim().slice(0, 60);
  const page = Math.max(1, Math.floor(Number(sp.page) || 1));
  const { total, rows } = await listAssets(q, page);
  const uses = await usesOf(rows.map((r) => r.fileName));
  const pages = Math.max(1, Math.ceil(total / MEDIA_LIMITS.pageSize));
  const href = (p: number) => `/admin/media?${new URLSearchParams({ ...(q ? { q } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`;

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="page-title">Media library</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-soft">
          Upload store pictures once and reuse them: “Choose from library” appears on home and landing page sections, product photos and recipe covers.
          Give each picture a short description; it&rsquo;s read out to blind shoppers and helps Google.
        </p>
      </div>

      <section className="card grid gap-3 p-5" aria-labelledby="up-h">
        <h2 id="up-h" className="font-bold">Upload pictures</h2>
        <ActionForm action={uploadMedia} reset className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div className="grid gap-1">
            <label htmlFor="files" className="label">Pictures (JPG, PNG or WebP, up to 5 MB each, {MEDIA_LIMITS.perUpload} at a time)</label>
            <input id="files" name="files" type="file" multiple required accept="image/jpeg,image/png,image/webp" className="block w-full text-sm file:mr-3 file:border-0 file:bg-leaf-50 file:px-4 file:py-2 file:font-bold file:text-leaf-800" />
          </div>
          <div className="grid gap-1">
            <label htmlFor="alt" className="label">Description (optional, for all of them)</label>
            <input id="alt" name="alt" maxLength={MEDIA_LIMITS.altMax} className="input" placeholder="e.g. Ragi noodles in a bowl with vegetables" />
          </div>
          <button className="btn-primary">Upload</button>
        </ActionForm>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-soft">{total} picture{total === 1 ? "" : "s"}{q ? ` matching “${q}”` : ""}</p>
        <form className="flex w-full gap-2 sm:w-auto" aria-label="Search pictures">
          <label htmlFor="mq" className="sr-only">Search</label>
          <input id="mq" name="q" defaultValue={q} className="input sm:w-64" placeholder="Name or description" />
          <button className="btn-ghost">Search</button>
        </form>
      </div>

      {rows.length === 0 ? (
        <p className="card p-8 text-center text-sm text-ink-soft">{q ? "No pictures match your search." : "No pictures yet. Upload some above."}</p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((a) => {
            const used = uses.get(a.fileName) ?? [];
            const url = libraryUrl(a.fileName);
            return (
              <li key={a.id} className="card grid content-start gap-3 overflow-hidden">
                <a href={url} target="_blank" rel="noopener" className="block bg-leaf-50">
                  {/* eslint-disable-next-line @next/next/no-img-element -- library pictures are served by our own route */}
                  <img src={url} alt={a.alt || ""} loading="lazy" className="aspect-[4/3] w-full object-contain" />
                </a>
                <div className="grid gap-3 px-4 pb-4">
                  <p className="text-xs text-ink-faint">
                    {a.width && a.height ? `${a.width} × ${a.height} · ` : ""}{formatBytes(a.sizeBytes)} · {a.mimeType.replace("image/", "").toUpperCase()}
                    {!a.alt && <span className="ml-1 font-semibold text-grain-700">· needs a description</span>}
                  </p>
                  <ActionForm action={saveMedia} className="grid gap-2">
                    <input type="hidden" name="id" value={a.id} />
                    <label className="grid gap-1 text-sm"><span className="label">Name</span><input name="title" required minLength={2} maxLength={MEDIA_LIMITS.titleMax} defaultValue={a.title} className="input" /></label>
                    <label className="grid gap-1 text-sm"><span className="label">Description</span><input name="alt" maxLength={MEDIA_LIMITS.altMax} defaultValue={a.alt} className="input" /></label>
                    <div><button className="btn-ghost px-4 py-2">Save</button></div>
                  </ActionForm>
                  <label className="grid gap-1 text-sm"><span className="label">Picture address</span><input readOnly value={url} className="input text-xs" /></label>
                  <div className="text-sm">
                    <p className="font-semibold">{used.length ? `Used in ${usageSummary(used)}` : "Not used yet"}</p>
                    {used.length > 0 && (
                      <ul className="mt-1 grid gap-0.5 text-xs">
                        {used.slice(0, 6).map((x, i) => <li key={i}><Link href={x.href} className="text-leaf-700 hover:underline">{x.label}</Link></li>)}
                        {used.length > 6 && <li className="text-ink-faint">and {used.length - 6} more</li>}
                      </ul>
                    )}
                  </div>
                  {used.length === 0 && (
                    <ActionForm action={deleteMedia} confirm={`Delete “${a.title}” from the library? This can't be undone.`}>
                      <input type="hidden" name="id" value={a.id} />
                      <button className="text-sm font-semibold text-red-700 underline">Delete</button>
                    </ActionForm>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center gap-3 text-sm">
          {page > 1 && <Link href={href(page - 1)} className="btn-ghost">Previous</Link>}
          <span>Page {page} of {pages}</span>
          {page < pages && <Link href={href(page + 1)} className="btn-ghost">Next</Link>}
        </nav>
      )}
    </div>
  );
}
