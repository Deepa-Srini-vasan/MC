"use client";

import { LibraryPicker, type PickerItem } from "../media/LibraryPicker";

import { useState } from "react";
import Link from "next/link";
import { useServerForm } from "@/components/useServerForm";
import { renderMarkdown, renderInline } from "@/lib/core/markdown";
import { saveArticle } from "../../articleActions";

export type ArticleFormValues = {
  id?: string;
  kind: string;
  title: string;
  slug: string;
  excerpt: string;
  coverImage: string;
  tags: string;
  productIds: string[];
  prepMinutes: string;
  cookMinutes: string;
  serves: string;
  ingredients: string;
  steps: string;
  body: string;
  author: string;
  seoTitle: string;
  seoDesc: string;
  status: string;
};

const slugify = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/g, "");

const isUploaded = (c: string) => c.startsWith("/api/media/articles/");

export function ArticleForm({ initial, products, library = [] }: { initial: ArticleFormValues; products: { id: string; name: string }[]; library?: PickerItem[] }) {
  const [state, onSubmit, pending] = useServerForm(saveArticle);
  const [kind, setKind] = useState(initial.kind);
  const [title, setTitle] = useState(initial.title);
  const [slug, setSlug] = useState(initial.slug);
  const [slugTouched, setSlugTouched] = useState(!!initial.id);
  const [body, setBody] = useState(initial.body);
  const [steps, setSteps] = useState(initial.steps);
  const [picked, setPicked] = useState<string[]>(initial.productIds);
  const [filter, setFilter] = useState("");
  const [coverUrl, setCoverUrl] = useState(isUploaded(initial.coverImage) ? "" : initial.coverImage);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [removeCover, setRemoveCover] = useState(false);
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [seoTitle, setSeoTitle] = useState(initial.seoTitle);
  const [seoDesc, setSeoDesc] = useState(initial.seoDesc);
  const isRecipe = kind === "RECIPE";
  const live = initial.status === "PUBLISHED";

  const shownCover = removeCover ? null : filePreview ?? (coverUrl.startsWith("https://") || coverUrl.startsWith("/api/media/library/") ? coverUrl : isUploaded(initial.coverImage) ? initial.coverImage : null);
  const shown = filter ? products.filter((p) => p.name.toLowerCase().includes(filter.toLowerCase()) || picked.includes(p.id)) : products;

  function pickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    setFileError(null);
    if (!f) return setFilePreview(null);
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { e.target.value = ""; setFilePreview(null); return setFileError("Choose a JPG, PNG or WebP picture"); }
    if (f.size > 5 * 1024 * 1024) { e.target.value = ""; setFilePreview(null); return setFileError("The picture must be under 5 MB"); }
    setRemoveCover(false);
    setFilePreview(URL.createObjectURL(f));
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-5" aria-busy={pending}>
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      <fieldset disabled={pending} className="contents">
        <section className="card grid gap-4 p-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="label mb-0">Type</span>
            {[["RECIPE", "Recipe"], ["ARTICLE", "Article"]].map(([v, l]) => (
              <label key={v} className={`cursor-pointer rounded-full px-4 py-1.5 text-sm font-bold ${kind === v ? "bg-leaf-700 text-white" : "bg-white text-ink shadow-[0_0_0_1px_rgb(var(--line))]"}`}>
                <input type="radio" name="kind" value={v} checked={kind === v} onChange={() => setKind(v)} className="sr-only" />{l}
              </label>
            ))}
            <span className={`pill ml-auto ${live ? "bg-leaf-50 text-leaf-800" : "bg-grain-50 text-grain-700"}`}>{live ? "Published" : "Draft"}</span>
          </div>
          <div>
            <label className="label" htmlFor="a-title">Title</label>
            <input id="a-title" name="title" required minLength={3} maxLength={120} value={title} className="input"
              onChange={(e) => { setTitle(e.target.value); if (!slugTouched) setSlug(slugify(e.target.value)); }} placeholder="e.g. Crispy ragi dosa" />
          </div>
          <div>
            <label className="label" htmlFor="a-slug">Web address</label>
            <div className="flex items-center gap-1 text-sm">
              <span className="text-ink-faint">/recipes/</span>
              <input id="a-slug" name="slug" value={slug} maxLength={80} className="input" aria-describedby="a-slug-h"
                onChange={(e) => { setSlugTouched(true); setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-")); }} />
            </div>
            <p id="a-slug-h" className="mt-1 text-xs text-ink-faint">Made from the title. Changing it on a published page breaks old links.</p>
          </div>
          <div>
            <label className="label" htmlFor="a-excerpt">Short summary <span className="font-normal text-ink-faint">(shown on cards, up to 300 characters)</span></label>
            <textarea id="a-excerpt" name="excerpt" maxLength={300} rows={2} defaultValue={initial.excerpt} className="input" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="a-tags">Tags <span className="font-normal text-ink-faint">(comma separated)</span></label>
              <input id="a-tags" name="tags" defaultValue={initial.tags} className="input" placeholder="breakfast, kids, gluten-free" />
            </div>
            <div>
              <label className="label" htmlFor="a-author">Author <span className="font-normal text-ink-faint">(optional)</span></label>
              <input id="a-author" name="author" maxLength={80} defaultValue={initial.author} className="input" placeholder="Nutri Foodzee kitchen" />
            </div>
          </div>
        </section>

        <section className="card grid gap-4 p-5" aria-labelledby="cover-h">
          <h2 id="cover-h" className="text-lg">Cover picture</h2>
          <div className="grid gap-4 sm:grid-cols-[180px_1fr]">
            <div className="grid aspect-[4/3] place-items-center overflow-hidden rounded-2xl bg-[#f3efe4] text-center text-xs text-ink-faint">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {shownCover ? <img src={shownCover} alt="Cover preview" className="h-full w-full object-cover" /> : <span className="px-3">No picture: the store shows a storybook illustration</span>}
            </div>
            <div className="grid content-start gap-3">
              <div>
                <label className="label" htmlFor="a-file">Upload a photo <span className="font-normal text-ink-faint">(JPG, PNG or WebP, up to 5 MB)</span></label>
                <input id="a-file" name="coverFile" type="file" accept="image/jpeg,image/png,image/webp" onChange={pickFile} className="block w-full text-sm file:mr-3 file:rounded-full file:border-0 file:bg-leaf-50 file:px-4 file:py-2 file:font-bold file:text-leaf-800" />
                {fileError && <p role="alert" className="mt-1 text-sm text-red-700">{fileError}</p>}
              </div>
              <div>
                <label className="label" htmlFor="a-cover-url">…or paste an image link</label>
                <input id="a-cover-url" name="coverUrl" value={coverUrl} onChange={(e) => setCoverUrl(e.target.value)} className="input" placeholder="https://…" pattern="https://.*|/api/media/library/[a-f0-9]{32}\.(jpg|png|webp)" />
                <div className="mt-2"><LibraryPicker items={library} onPick={(_, address) => { setCoverUrl(address); setRemoveCover(false); }} /></div>
              </div>
              {(initial.coverImage || filePreview) && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="removeCover" value="1" checked={removeCover} onChange={(e) => setRemoveCover(e.target.checked)} /> Remove the cover picture
                </label>
              )}
            </div>
          </div>
        </section>

        {isRecipe && (
          <section className="card grid gap-4 p-5" aria-labelledby="recipe-h">
            <h2 id="recipe-h" className="text-lg">Recipe details</h2>
            <div className="grid grid-cols-3 gap-3">
              <div><label className="label" htmlFor="a-prep">Prep (min)</label><input id="a-prep" name="prepMinutes" type="number" min={0} max={1440} defaultValue={initial.prepMinutes} className="input" inputMode="numeric" /></div>
              <div><label className="label" htmlFor="a-cook">Cook (min)</label><input id="a-cook" name="cookMinutes" type="number" min={0} max={1440} defaultValue={initial.cookMinutes} className="input" inputMode="numeric" /></div>
              <div><label className="label" htmlFor="a-serves">Serves</label><input id="a-serves" name="serves" type="number" min={1} max={100} defaultValue={initial.serves} className="input" inputMode="numeric" /></div>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <div>
                <label className="label" htmlFor="a-ing">Ingredients <span className="font-normal text-ink-faint">(one per line)</span></label>
                <textarea id="a-ing" name="ingredients" rows={10} defaultValue={initial.ingredients} className="input font-mono text-[13px]" placeholder={"1 cup Nutri Foodzee ragi flour\n½ cup rice flour\nSalt to taste"} />
              </div>
              <div>
                <label className="label" htmlFor="a-steps">Method steps <span className="font-normal text-ink-faint">(one step per line; **bold** and links work)</span></label>
                <textarea id="a-steps" name="steps" rows={10} value={steps} onChange={(e) => setSteps(e.target.value)} className="input font-mono text-[13px]" placeholder={"Mix the flours with water into a thin batter.\nHeat a tawa and pour a ladle of batter."} />
              </div>
            </div>
          </section>
        )}

        <section className="card grid gap-3 p-5" aria-labelledby="body-h">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="body-h" className="text-lg">{isRecipe ? "Story & tips" : "Article text"}</h2>
            <div role="tablist" aria-label="Editor view" className="flex gap-1 rounded-full bg-[#f3efe4] p-1 lg:hidden">
              {(["write", "preview"] as const).map((t) => (
                <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`rounded-full px-3 py-1 text-sm font-bold ${tab === t ? "bg-white shadow" : "text-ink-soft"}`}>{t === "write" ? "Write" : "Preview"}</button>
              ))}
            </div>
          </div>
          <p className="text-xs text-ink-faint">
            Formatting: <code># Heading</code>, <code>## Smaller heading</code>, <code>**bold**</code>, <code>*italic*</code>, <code>- list item</code>, <code>1. numbered</code>, <code>&gt; quote</code>, <code>[link text](https://…)</code>. Leave a blank line between paragraphs.
          </p>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className={tab === "preview" ? "hidden lg:block" : ""}>
              <label className="sr-only" htmlFor="a-body">Text (Markdown)</label>
              <textarea id="a-body" name="body" rows={18} value={body} onChange={(e) => setBody(e.target.value)} maxLength={50000} className="input min-h-[320px] font-mono text-[13px]" />
            </div>
            <div className={`${tab === "write" ? "hidden lg:grid" : "grid"} max-h-[560px] content-start gap-3 overflow-y-auto rounded-2xl border border-dashed border-leaf-200 bg-white p-4 text-[15px] leading-relaxed`} aria-label="Preview" aria-live="polite">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-ink-faint">Preview</p>
              {isRecipe && steps.trim() && (
                <ol className="grid list-decimal gap-1 pl-5 text-sm">{steps.split("\n").filter((s) => s.trim()).map((s, i) => <li key={i}>{renderInline(s.trim())}</li>)}</ol>
              )}
              {body.trim() ? renderMarkdown(body) : <p className="text-sm text-ink-faint">Nothing written yet.</p>}
            </div>
          </div>
        </section>

        <section className="card grid gap-3 p-5" aria-labelledby="prod-h">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="prod-h" className="text-lg">Linked products <span className="text-sm font-bold text-ink-faint">({picked.length} chosen)</span></h2>
            <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Find a product" aria-label="Find a product" className="input max-w-xs py-1.5" />
          </div>
          <p className="text-xs text-ink-faint">Shown as “Shop this recipe” with an “Add all to cart” button, and this recipe appears on those product pages.</p>
          <ul className="grid max-h-64 gap-1 overflow-y-auto sm:grid-cols-2">
            {shown.map((p) => (
              <li key={p.id}>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-leaf-50">
                  <input type="checkbox" name="productIds" value={p.id} checked={picked.includes(p.id)} onChange={(e) => setPicked((x) => (e.target.checked ? [...x, p.id] : x.filter((y) => y !== p.id)))} className="accent-leaf-700" />
                  {p.name}
                </label>
              </li>
            ))}
            {shown.length === 0 && <li className="text-sm text-ink-faint">No products match.</li>}
          </ul>
        </section>

        <section className="card grid gap-4 p-5" aria-labelledby="seo-h">
          <h2 id="seo-h" className="text-lg">Search engines <span className="text-sm font-bold text-ink-faint">(optional)</span></h2>
          <div>
            <label className="label" htmlFor="a-seot">Search title <span className="font-normal text-ink-faint">({seoTitle.length}/70; defaults to the title)</span></label>
            <input id="a-seot" name="seoTitle" maxLength={70} value={seoTitle} onChange={(e) => setSeoTitle(e.target.value)} className="input" />
          </div>
          <div>
            <label className="label" htmlFor="a-seod">Search description <span className="font-normal text-ink-faint">({seoDesc.length}/170; defaults to the summary)</span></label>
            <textarea id="a-seod" name="seoDesc" maxLength={170} rows={2} value={seoDesc} onChange={(e) => setSeoDesc(e.target.value)} className="input" />
          </div>
        </section>

        <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-2 rounded-full bg-white/95 p-2 shadow-[0_10px_30px_-12px_rgba(27,90,10,.5)] backdrop-blur">
          {live ? (
            <>
              <button name="intent" value="publish" className="btn-primary">Save changes</button>
              <button name="intent" value="unpublish" className="btn-ghost">Unpublish</button>
            </>
          ) : (
            <>
              <button name="intent" value="publish" className="btn-primary">Publish</button>
              <button name="intent" value="save" className="btn-ghost">Save draft</button>
            </>
          )}
          {live && <Link href={`/recipes/${initial.slug}`} target="_blank" className="btn-ghost">View on store<span className="sr-only"> (opens in a new tab)</span></Link>}
          <span className="min-w-0 flex-1 px-2 text-sm" aria-live="polite">
            {pending ? "Saving…" : state?.error ? <span role="alert" className="font-semibold text-red-700">{state.error}</span> : state?.message ? <span className="font-semibold text-leaf-700">{state.message}</span> : null}
          </span>
        </div>
      </fieldset>
    </form>
  );
}
