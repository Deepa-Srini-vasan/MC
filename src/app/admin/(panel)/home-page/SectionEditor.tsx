"use client";

/* eslint-disable @typescript-eslint/no-explicit-any -- the config is a per-type JSON object; the server validates it with zod */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useServerForm } from "@/components/useServerForm";
import { PRODUCT_SOURCES, SWATCHES, type SectionType } from "@/lib/content/homeSectionTypes";
import { saveSection } from "../../homeActions";
import { LibraryPicker, type PickerItem } from "../media/LibraryPicker";
import { SectionPreview, type PreviewData } from "./SectionPreview";

type Cfg = Record<string, any>;
type Option = { id: string; name: string; isActive?: boolean };
type OfferOption = { id: string; name: string; label: string; endsAt: string; live: boolean };

const MAX_BYTES = 5 * 1024 * 1024;

export function SectionEditor({
  initial, categories, products, offers, pageName = "the home page", library = [],
}: {
  initial: { id: string; type: SectionType; title: string; isActive: boolean; startsAt: string; endsAt: string; config: Cfg };
  categories: Option[];
  products: Option[];
  offers: OfferOption[];
  /** Where the section shows: "the home page" or "this landing page". */
  pageName?: string;
  /** Media library pictures for "Choose from library". */
  library?: PickerItem[];
}) {
  const [state, onSubmit, pending] = useServerForm(saveSection);
  const [c, setC] = useState<Cfg>(initial.config);
  const [title, setTitle] = useState(initial.title);
  const [isActive, setIsActive] = useState(initial.isActive);
  const [startsAt, setStartsAt] = useState(initial.startsAt);
  const [endsAt, setEndsAt] = useState(initial.endsAt);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [fileError, setFileError] = useState("");
  const [filter, setFilter] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const type = initial.type;

  // The header's Turn on/off button changes the row: follow it.
  useEffect(() => setIsActive(initial.isActive), [initial.isActive]);
  // After an upload is saved, the section points at the stored picture.
  useEffect(() => {
    if (state?.ok && state.imageUrl) {
      setC((x) => ({ ...x, imageUrl: state.imageUrl }));
      setFilePreview(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  }, [state]);
  useEffect(() => () => { if (filePreview) URL.revokeObjectURL(filePreview); }, [filePreview]);

  const set = (k: string, v: unknown) => setC((x) => ({ ...x, [k]: v }));
  const f = (k: string) => `hs-${k}`;
  const toggleIn = (k: string, id: string, max = 99) =>
    setC((x) => {
      const arr: string[] = x[k] ?? [];
      return { ...x, [k]: arr.includes(id) ? arr.filter((y) => y !== id) : arr.length >= max ? arr : [...arr, id] };
    });

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setFileError("");
    if (!file) return setFilePreview(null);
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      setFileError("Choose a JPG, PNG or WebP picture.");
      e.target.value = "";
      return;
    }
    if (file.size > MAX_BYTES) {
      setFileError("That picture is over 5 MB. Please make it smaller.");
      e.target.value = "";
      return;
    }
    setFilePreview(URL.createObjectURL(file));
  };

  const preview: PreviewData = {
    type,
    config: filePreview ? { ...c, imageUrl: filePreview } : c,
    categories, products,
    offer: type === "FLASH_SALE" ? offers.find((o) => o.id === c.offerId) ?? null : null,
  };

  const Text = ({ k, label, max, area, placeholder, hint }: { k: string; label: string; max: number; area?: boolean; placeholder?: string; hint?: string }) => (
    <div className={area ? "sm:col-span-2" : ""}>
      <label className="label" htmlFor={f(k)}>{label}</label>
      {area ? (
        <textarea id={f(k)} value={c[k] ?? ""} onChange={(e) => set(k, e.target.value)} maxLength={max} rows={4} className="input" placeholder={placeholder} aria-describedby={hint ? f(`${k}-h`) : undefined} />
      ) : (
        <input id={f(k)} value={c[k] ?? ""} onChange={(e) => set(k, e.target.value)} maxLength={max} className="input" placeholder={placeholder} aria-describedby={hint ? f(`${k}-h`) : undefined} />
      )}
      {hint && <p id={f(`${k}-h`)} className="mt-1 text-xs text-ink-soft">{hint}</p>}
    </div>
  );
  const Choice = ({ k, label, options }: { k: string; label: string; options: [string, string][] }) => (
    <fieldset className="sm:col-span-2">
      <legend className="label">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(([v, l]) => (
          <label key={v} className={`pill cursor-pointer border px-3 py-1.5 text-[13px] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-leaf-500 ${c[k] === v ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white text-ink-soft"}`}>
            <input type="radio" name={`opt-${k}`} value={v} checked={c[k] === v} onChange={() => set(k, v)} className="sr-only" />
            {l}
          </label>
        ))}
      </div>
    </fieldset>
  );
  const Swatches = ({ k, allowNone = true }: { k: string; allowNone?: boolean }) => (
    <fieldset className="sm:col-span-2">
      <legend className="label">Background colour</legend>
      <div className="flex flex-wrap gap-2">
        {Object.entries(SWATCHES).filter(([v]) => allowNone || v !== "none").map(([v, s]) => (
          <label key={v} className="flex cursor-pointer items-center gap-2 rounded-lg border border-line bg-white px-3 py-1.5 text-sm has-[:checked]:border-leaf-600 has-[:checked]:bg-leaf-50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-leaf-500">
            <input type="radio" name={`sw-${k}`} value={v} checked={c[k] === v} onChange={() => set(k, v)} className="sr-only" />
            <span className="h-4 w-6 rounded ring-1 ring-black/10" style={{ background: s.hex }} aria-hidden />
            {s.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
  const Num = ({ k, label, min, max }: { k: string; label: string; min: number; max: number }) => (
    <div>
      <label className="label" htmlFor={f(k)}>{label}</label>
      <input id={f(k)} type="number" min={min} max={max} value={c[k] ?? min} onChange={(e) => set(k, Math.max(min, Math.min(max, Math.round(Number(e.target.value) || min))))} className="input tnum" />
    </div>
  );
  const Check = ({ k, label, hint }: { k: string; label: string; hint?: string }) => (
    <label className="flex items-start gap-2 text-sm sm:col-span-2">
      <input type="checkbox" checked={!!c[k]} onChange={(e) => set(k, e.target.checked)} className="mt-0.5 accent-leaf-700" />
      <span><b>{label}</b>{hint && <span className="block text-xs text-ink-soft">{hint}</span>}</span>
    </label>
  );
  const ImageField = () => (
    <div className="grid gap-3 sm:col-span-2 sm:grid-cols-2">
      <div>
        <label className="label" htmlFor={f("file")}>Upload a picture</label>
        <input ref={fileRef} id={f("file")} name="image" type="file" accept="image/jpeg,image/png,image/webp" onChange={onFile} className="block w-full text-sm file:mr-3 file:rounded-full file:border-0 file:bg-leaf-50 file:px-4 file:py-2 file:font-bold file:text-leaf-800" aria-describedby={f("file-h")} />
        <p id={f("file-h")} className="mt-1 text-xs text-ink-soft">JPG, PNG or WebP, up to 5 MB. Wide pictures (about 1600 × 900) look best.</p>
        {fileError && <p role="alert" className="mt-1 text-xs font-semibold text-red-700">{fileError}</p>}
      </div>
      <div>
        <label className="label" htmlFor={f("imageUrl")}>…or picture address</label>
        <input id={f("imageUrl")} value={c.imageUrl ?? ""} onChange={(e) => set("imageUrl", e.target.value)} maxLength={500} className="input" placeholder="https://… or /story/fields.webp" disabled={!!filePreview} />
        {c.imageUrl && !filePreview && <button type="button" onClick={() => set("imageUrl", "")} className="mt-1 text-xs font-semibold text-red-700 underline">Remove picture</button>}
        {!filePreview && (
          <div className="mt-2">
            <LibraryPicker items={library} onPick={(item, address) => setC((x) => ({ ...x, imageUrl: address, imageAlt: (x.imageAlt as string) || item.alt }))} />
          </div>
        )}
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor={f("imageAlt")}>Describe the picture</label>
        <input id={f("imageAlt")} value={c.imageAlt ?? ""} onChange={(e) => set("imageAlt", e.target.value)} maxLength={160} className="input" placeholder="Bowl of ragi noodles with vegetables" aria-describedby={f("alt-h")} />
        <p id={f("alt-h")} className="mt-1 text-xs text-ink-soft">For customers using screen readers, and for Google.</p>
      </div>
    </div>
  );

  const shownProducts = filter ? products.filter((p) => p.name.toLowerCase().includes(filter.toLowerCase()) || (c.productIds ?? []).includes(p.id)) : products;

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
      <form onSubmit={onSubmit} className="grid gap-5" aria-busy={pending} encType="multipart/form-data">
        <input type="hidden" name="id" value={initial.id} />
        <input type="hidden" name="config" value={JSON.stringify(c)} />
        <fieldset disabled={pending} className="contents">
          <section className="card grid gap-3 p-5 sm:grid-cols-2">
            <h2 className="font-bold sm:col-span-2">Content</h2>
            {type === "BANNER" && (
              <>
                {Choice({ k: "layout", label: "Layout", options: [["full", "Full width"], ["half", "Half width"], ["split", "Picture beside text"], ["cover", "Picture behind text"]] })}
                <p className="-mt-1 text-xs text-ink-soft sm:col-span-2">Full and half-width banners placed next to each other become one swipeable slider with dots. “Picture beside text” on the page colour looks like a storybook chapter.</p>
                {c.layout === "split" && Choice({ k: "imageSide", label: "Picture on the", options: [["left", "Left"], ["right", "Right"]] })}
                {Swatches({ k: "bg" })}
                {ImageField()}
                {Text({ k: "eyebrow", label: "Small heading (optional)", max: 60, placeholder: "Royal delivery" })}
                {Text({ k: "headline", label: "Headline", max: 100 })}
                {Text({ k: "subtext", label: "Text", max: 400, area: true, hint: "{subscriptionPct} shows the subscription discount, {freeShippingAbove} the free delivery amount." })}
                {Text({ k: "buttonLabel", label: "Button label", max: 40, placeholder: "Shop now" })}
                {Text({ k: "buttonLink", label: "Button link", max: 300, placeholder: "/c/all", hint: "A page here (/c/noodles-pasta), a part of the home page (#story) or https://…" })}
                {Check({ k: "autoplay", label: "Play the slider automatically", hint: "Only read from the first banner of a slider. Off by default; never plays for visitors who ask for reduced motion." })}
              </>
            )}
            {type === "TEXT" && (
              <>
                {Choice({ k: "style", label: "Style", options: [["plain", "Plain"], ["card", "Storybook card"], ["band", "Green band"], ["princess", "Princess banner"]] })}
                {Choice({ k: "headingTag", label: "Heading level", options: [["h2", "Section heading"], ["h1", "Main page heading (only one per page)"]] })}
                {Text({ k: "eyebrow", label: "Small heading (optional)", max: 60 })}
                {Text({ k: "heading", label: "Heading", max: 120 })}
                {Text({ k: "body", label: "Text", max: 2000, area: true, hint: "Blank line = new paragraph. Start lines with “- ” for a list (on the green band, “- **Title** — words” makes tiles). **bold**, *italic*, [link text](/c/all)." })}
                <fieldset className="grid gap-2 sm:col-span-2">
                  <legend className="label">Buttons (up to 2)</legend>
                  {(c.buttons ?? []).map((b: Cfg, i: number) => (
                    <div key={i} className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-[1fr_1fr_auto_auto]">
                      <input aria-label={`Button ${i + 1} label`} value={b.label} maxLength={40} onChange={(e) => set("buttons", c.buttons.map((x: Cfg, j: number) => (j === i ? { ...x, label: e.target.value } : x)))} className="input" placeholder="Label" />
                      <input aria-label={`Button ${i + 1} link`} value={b.link} maxLength={300} onChange={(e) => set("buttons", c.buttons.map((x: Cfg, j: number) => (j === i ? { ...x, link: e.target.value } : x)))} className="input" placeholder="/c/all" />
                      <select aria-label={`Button ${i + 1} style`} value={b.kind} onChange={(e) => set("buttons", c.buttons.map((x: Cfg, j: number) => (j === i ? { ...x, kind: e.target.value } : x)))} className="input">
                        <option value="primary">Green</option><option value="ghost">Outline</option><option value="accent">Gold</option>
                      </select>
                      <button type="button" onClick={() => set("buttons", c.buttons.filter((_: Cfg, j: number) => j !== i))} className="btn-ghost text-red-700">Remove</button>
                    </div>
                  ))}
                  {(c.buttons ?? []).length < 2 && <button type="button" onClick={() => set("buttons", [...(c.buttons ?? []), { label: "Shop now", link: "/c/all", kind: "primary" }])} className="btn-ghost justify-self-start">Add a button</button>}
                </fieldset>
                {ImageField()}
              </>
            )}
            {type === "PRODUCTS" && (
              <>
                {Text({ k: "eyebrow", label: "Small heading", max: 60 })}
                {Text({ k: "heading", label: "Heading", max: 100 })}
                {Text({ k: "subtext", label: "Line under the heading", max: 240 })}
                {Choice({ k: "source", label: "Which products", options: Object.entries(PRODUCT_SOURCES) })}
                {c.source === "category" && (
                  <div className="sm:col-span-2">
                    <label className="label" htmlFor={f("cat")}>Category</label>
                    <select id={f("cat")} value={c.categoryId ?? ""} onChange={(e) => set("categoryId", e.target.value)} className="input">
                      <option value="">Choose…</option>
                      {categories.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                    </select>
                  </div>
                )}
                {c.source === "picked" && (
                  <div className="grid gap-2 sm:col-span-2">
                    <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} className="input" placeholder="Filter products…" aria-label="Filter products" />
                    <div className="grid max-h-64 gap-1 overflow-y-auto rounded-lg border border-line p-2 sm:grid-cols-2">
                      {shownProducts.map((p) => (
                        <label key={p.id} className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-leaf-50">
                          <input type="checkbox" checked={(c.productIds ?? []).includes(p.id)} onChange={() => toggleIn("productIds", p.id, 12)} className="accent-leaf-700" />
                          <span>{p.name}{p.isActive === false && <span className="text-ink-faint"> (not on sale)</span>}</span>
                        </label>
                      ))}
                    </div>
                    <p className="text-xs text-ink-soft">{(c.productIds ?? []).length} of 12 picked, shown in the order you tick them. Products not on sale are skipped on the store.</p>
                  </div>
                )}
                {Num({ k: "limit", label: "How many (4–12)", min: 4, max: 12 })}
                {Choice({ k: "layout", label: "Layout", options: [["grid", "Grid"], ["scroller", "Sideways scroller"]] })}
                {Text({ k: "seeAllLabel", label: "“See all” link text (optional)", max: 30, placeholder: "See all" })}
                {Text({ k: "seeAllLink", label: "“See all” link", max: 300, placeholder: "/c/all" })}
              </>
            )}
            {type === "CATEGORIES" && (
              <>
                {Text({ k: "eyebrow", label: "Small heading", max: 60 })}
                {Text({ k: "heading", label: "Heading", max: 100 })}
                {Text({ k: "subtext", label: "Line under the heading", max: 240 })}
                <fieldset className="grid gap-2 sm:col-span-2">
                  <legend className="label">Categories (none ticked = all, in the store’s order)</legend>
                  <div className="grid gap-1 rounded-lg border border-line p-2 sm:grid-cols-2">
                    {categories.map((x) => (
                      <label key={x.id} className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-leaf-50">
                        <input type="checkbox" checked={(c.categoryIds ?? []).includes(x.id)} onChange={() => toggleIn("categoryIds", x.id, 24)} className="accent-leaf-700" />
                        {x.name}
                      </label>
                    ))}
                  </div>
                </fieldset>
                {Check({ k: "showImages", label: "Show pictures", hint: "Each category shows its first product’s picture in a round medallion. Off shows simple name buttons." })}
              </>
            )}
            {type === "FLASH_SALE" && (
              <>
                <div className="sm:col-span-2">
                  <label className="label" htmlFor={f("offer")}>Offer</label>
                  <select id={f("offer")} value={c.offerId ?? ""} onChange={(e) => set("offerId", e.target.value)} className="input">
                    <option value="">Choose an offer…</option>
                    {offers.map((o) => <option key={o.id} value={o.id}>{o.name} — {o.live ? "live" : "not live"}</option>)}
                  </select>
                  <p className="mt-1 text-xs text-ink-soft">
                    Only offers with “Show countdown” ticked and an end date are listed (<Link href="/admin/offers" className="underline">Automatic offers</Link>). The section hides itself whenever the offer isn’t live, and when the countdown reaches zero.
                  </p>
                </div>
                {Text({ k: "eyebrow", label: "Small heading", max: 60, placeholder: "Flash sale" })}
                {Text({ k: "heading", label: "Heading (empty = the offer’s label)", max: 100 })}
                {Text({ k: "subtext", label: "Line under the heading", max: 240 })}
                {Num({ k: "limit", label: "Products to show (4–12)", min: 4, max: 12 })}
                {Choice({ k: "layout", label: "Layout", options: [["scroller", "Sideways scroller"], ["grid", "Grid"]] })}
              </>
            )}
            {type === "TESTIMONIALS" && (
              <>
                {Text({ k: "eyebrow", label: "Small heading", max: 60 })}
                {Text({ k: "heading", label: "Heading", max: 100 })}
                {Choice({ k: "source", label: "Quotes from", options: [["reviews", "Approved 4★ and 5★ reviews"], ["manual", "Quotes I type in"]] })}
                {Num({ k: "limit", label: "How many (2–9)", min: 2, max: 9 })}
                {c.source === "manual" && (
                  <fieldset className="grid gap-2 sm:col-span-2">
                    <legend className="label">Quotes</legend>
                    {(c.quotes ?? []).map((q: Cfg, i: number) => (
                      <div key={i} className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-2">
                        <textarea aria-label={`Quote ${i + 1}`} value={q.quote} maxLength={400} rows={2} onChange={(e) => set("quotes", c.quotes.map((x: Cfg, j: number) => (j === i ? { ...x, quote: e.target.value } : x)))} className="input sm:col-span-2" placeholder="My kids finish the whole bowl!" />
                        <input aria-label={`Quote ${i + 1} name`} value={q.name} maxLength={60} onChange={(e) => set("quotes", c.quotes.map((x: Cfg, j: number) => (j === i ? { ...x, name: e.target.value } : x)))} className="input" placeholder="Name (e.g. Priya)" />
                        <input aria-label={`Quote ${i + 1} place`} value={q.place} maxLength={60} onChange={(e) => set("quotes", c.quotes.map((x: Cfg, j: number) => (j === i ? { ...x, place: e.target.value } : x)))} className="input" placeholder="Place (e.g. Chennai)" />
                        <button type="button" onClick={() => set("quotes", c.quotes.filter((_: Cfg, j: number) => j !== i))} className="btn-ghost justify-self-start text-red-700">Remove</button>
                      </div>
                    ))}
                    {(c.quotes ?? []).length < 9 && <button type="button" onClick={() => set("quotes", [...(c.quotes ?? []), { quote: "", name: "", place: "" }])} className="btn-ghost justify-self-start">Add a quote</button>}
                    <p className="text-xs text-ink-soft">Only use real quotes you have permission to share.</p>
                  </fieldset>
                )}
                {Swatches({ k: "bg" })}
              </>
            )}
            {type === "RECIPES" && (
              <>
                {Text({ k: "eyebrow", label: "Small heading", max: 60 })}
                {Text({ k: "heading", label: "Heading", max: 100 })}
                {Choice({ k: "kind", label: "Show", options: [["RECIPE", "Recipes"], ["ARTICLE", "Articles"], ["ALL", "Both"]] })}
                {Num({ k: "limit", label: "How many (2–9)", min: 2, max: 9 })}
                <p className="text-xs text-ink-soft sm:col-span-2">The newest published ones are shown. While there are none, the section stays hidden.</p>
              </>
            )}
            {type === "NEEDS" && (
              <>
                {Text({ k: "eyebrow", label: "Small heading", max: 60 })}
                {Text({ k: "heading", label: "Heading", max: 100 })}
                {Text({ k: "subtext", label: "Line under the heading", max: 240, area: true })}
                <fieldset className="grid gap-2 sm:col-span-2">
                  <legend className="label">Tiles (up to 8)</legend>
                  {(c.tiles ?? []).map((tile: Cfg, i: number) => {
                    const upd = (k: string, v: unknown) => set("tiles", c.tiles.map((x: Cfg, j: number) => (j === i ? { ...x, [k]: v } : x)));
                    return (
                      <div key={i} className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-[2fr_1fr_3fr]">
                        <input aria-label={`Tile ${i + 1} label`} value={tile.label} maxLength={40} onChange={(e) => upd("label", e.target.value)} className="input" placeholder="For kids" />
                        <input aria-label={`Tile ${i + 1} emoji`} value={tile.emoji ?? ""} maxLength={8} onChange={(e) => upd("emoji", e.target.value)} className="input text-center" placeholder="🧒" />
                        <input aria-label={`Tile ${i + 1} link`} value={tile.link} maxLength={300} onChange={(e) => upd("link", e.target.value)} className="input" placeholder="/c/all?tag=kids" />
                        <input aria-label={`Tile ${i + 1} picture (optional)`} value={tile.imageUrl ?? ""} maxLength={500} onChange={(e) => upd("imageUrl", e.target.value)} className="input sm:col-span-2" placeholder="Picture address (optional; from Media library)" />
                        <select aria-label={`Tile ${i + 1} colour`} value={tile.bg ?? "cream"} onChange={(e) => upd("bg", e.target.value)} className="input">
                          {Object.entries(SWATCHES).filter(([v]) => v !== "none").map(([v, s]) => <option key={v} value={v}>{s.label}</option>)}
                        </select>
                        <button type="button" onClick={() => set("tiles", c.tiles.filter((_: Cfg, j: number) => j !== i))} className="btn-ghost justify-self-start text-red-700">Remove</button>
                      </div>
                    );
                  })}
                  {(c.tiles ?? []).length < 8 && <button type="button" onClick={() => set("tiles", [...(c.tiles ?? []), { label: "", emoji: "", link: "/c/all?tag=", imageUrl: "", bg: "cream" }])} className="btn-ghost justify-self-start">Add a tile</button>}
                  <p className="text-xs text-ink-soft">Link each tile to products with a tag, e.g. <code>/c/all?tag=kids</code> or <code>/c/all?tag=high-protein</code> (tags are set on each product). Describe what is in the pack; avoid health claims such as “for diabetics” unless your labels and FSSAI approval allow them.</p>
                </fieldset>
              </>
            )}
            {type === "REELS" && (
              <>
                {Text({ k: "eyebrow", label: "Small heading", max: 60 })}
                {Text({ k: "heading", label: "Heading", max: 100 })}
                {Text({ k: "subtext", label: "Line under the heading", max: 240, area: true })}
                <fieldset className="grid gap-2 sm:col-span-2">
                  <legend className="label">Reels (up to 8)</legend>
                  {(c.reels ?? []).map((r: Cfg, i: number) => {
                    const upd = (k: string, v: unknown) => set("reels", c.reels.map((x: Cfg, j: number) => (j === i ? { ...x, [k]: v } : x)));
                    return (
                      <div key={i} className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-2">
                        <input aria-label={`Reel ${i + 1} Instagram address`} value={r.url} maxLength={300} onChange={(e) => upd("url", e.target.value)} className="input sm:col-span-2" placeholder="https://www.instagram.com/reel/AbC123/" />
                        <input aria-label={`Reel ${i + 1} caption`} value={r.caption ?? ""} maxLength={120} onChange={(e) => upd("caption", e.target.value)} className="input" placeholder="Ragi noodles in 5 minutes" />
                        <input aria-label={`Reel ${i + 1} cover picture (optional)`} value={r.imageUrl ?? ""} maxLength={500} onChange={(e) => upd("imageUrl", e.target.value)} className="input" placeholder="Cover picture address (optional)" />
                        <button type="button" onClick={() => set("reels", c.reels.filter((_: Cfg, j: number) => j !== i))} className="btn-ghost justify-self-start text-red-700">Remove</button>
                      </div>
                    );
                  })}
                  {(c.reels ?? []).length < 8 && <button type="button" onClick={() => set("reels", [...(c.reels ?? []), { url: "", caption: "", imageUrl: "" }])} className="btn-ghost justify-self-start">Add a reel</button>}
                  <p className="text-xs text-ink-soft">On Instagram, open the reel → ⋯ → Copy link, and paste it here. Add a cover picture (a still from the reel, uploaded to the Media library) so the card isn’t just a colour.</p>
                </fieldset>
                {Text({ k: "profileUrl", label: "Your Instagram profile (optional)", max: 200, placeholder: "https://www.instagram.com/nutrifoodzee/" })}
              </>
            )}
            {type === "NEWSLETTER" && (
              <>
                {Text({ k: "eyebrow", label: "Small heading", max: 60 })}
                {Text({ k: "heading", label: "Heading", max: 100 })}
                {Text({ k: "text", label: "Text", max: 300, area: true })}
                {Text({ k: "buttonLabel", label: "Button label", max: 40, placeholder: "Join the Club" })}
                <p className="text-xs text-ink-soft sm:col-span-2">The button opens phone sign-in and then My account. Signed-up customers get offer messages unless they opt out.</p>
                {Swatches({ k: "bg", allowNone: false })}
              </>
            )}
              {Text({ k: "anchor", label: "Anchor (optional)", max: 40, placeholder: "offers", hint: "Lets buttons jump here with #offers. Lowercase letters, numbers and dashes." })}
          </section>

          <section className="card grid gap-3 p-5 sm:grid-cols-2">
            <h2 className="font-bold sm:col-span-2">Name and schedule</h2>
            <div className="sm:col-span-2">
              <label className="label" htmlFor={f("title")}>Name (staff only)</label>
              <input id={f("title")} name="title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} className="input" />
            </div>
            <div>
              <label className="label" htmlFor={f("start")}>Show from (India time)</label>
              <input id={f("start")} name="startsAt" type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} className="input" />
            </div>
            <div>
              <label className="label" htmlFor={f("end")}>Hide after (India time)</label>
              <input id={f("end")} name="endsAt" type="datetime-local" value={endsAt} min={startsAt || undefined} onChange={(e) => setEndsAt(e.target.value)} className="input" />
            </div>
            <p className="-mt-1 text-xs text-ink-soft sm:col-span-2">Leave both empty to show it all the time. Customers see it only while it’s switched on and inside these times.</p>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" name="isActive" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="accent-leaf-700" />
              <b>Show on {pageName}</b>
            </label>
          </section>

          {state?.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{state.error}</p>}
          {!state?.error && state?.message && <p role="status" className="text-sm text-leaf-700">{state.message}</p>}
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" disabled={pending || !!fileError}>{pending ? "Saving…" : "Save section"}</button>
          </div>
        </fieldset>
      </form>

      <aside className="xl:sticky xl:top-24" aria-label="Live preview">
        <p className="label">Live preview</p>
        <SectionPreview data={preview} />
        <p className="mt-2 text-xs text-ink-soft">A rough, scaled-down look. Product and review sections show placeholders here; use “Preview” to see the real thing.</p>
      </aside>
    </div>
  );
}
