import { db } from "@/lib/core/db";
import { MAX_VIDEOS, PROVIDER_LABEL, thumbUrl, watchUrl, type VideoProvider } from "@/lib/catalog/productVideoRules";
import { addProductVideo, approveProductVideo, moveProductVideo, removeProductVideo } from "../../../productVideoActions";
import { ActionForm } from "../../suppliers/ActionForm";

/** Product videos on the admin product page (src/lib/catalog/productVideoRules.ts). */
export async function VideosCard({ productId, isAdmin, color }: { productId: string; isAdmin: boolean; color: string }) {
  const videos = await db.productVideo.findMany({ where: { productId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
  const small = "text-xs font-semibold text-leaf-700 underline disabled:opacity-40";
  return (
    <section className="card grid gap-3 p-5" aria-labelledby="vid-h">
      <div>
        <h2 id="vid-h" className="font-bold">Videos <span className="text-sm font-normal text-ink-soft">({videos.length} of {MAX_VIDEOS})</span></h2>
        <p className="text-sm text-ink-soft">Shown under the photo on the product page. Paste a YouTube or Vimeo link, or the https address of an .mp4 file. Nothing loads from YouTube or Vimeo until the shopper presses play.</p>
      </div>
      {videos.length > 0 && (
        <ul className="grid gap-3">
          {videos.map((v, i) => {
            const ref = { provider: v.provider as VideoProvider, ref: v.ref };
            const thumb = thumbUrl(ref);
            return (
              <li key={v.id} className="flex flex-wrap items-center gap-3 text-sm">
                {thumb
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={thumb} alt="" className="h-14 w-24 rounded-lg object-cover" />
                  : <span className="grid h-14 w-24 place-items-center rounded-lg text-xl text-white" style={{ background: color }} aria-hidden>▶</span>}
                <span className="min-w-0 grow">
                  <a href={watchUrl(ref)} target="_blank" rel="noopener noreferrer" className="font-semibold underline">{v.title}</a>
                  <span className="block text-xs text-ink-soft">{PROVIDER_LABEL[ref.provider]} · added by {v.addedBy}</span>
                  {!v.approved && <span className="pill mt-1 bg-grain-100 text-grain-700">Waiting for approval</span>}
                </span>
                <span className="flex flex-wrap items-center gap-3">
                  {!v.approved && isAdmin && (
                    <ActionForm action={approveProductVideo} submitLabel="Approve" buttonClass="btn-primary px-3 py-1 text-xs" className="flex items-center gap-2"><input type="hidden" name="id" value={v.id} /></ActionForm>
                  )}
                  {i > 0 && <ActionForm action={moveProductVideo} submitLabel="↑ Up" buttonClass={small} className="flex items-center"><input type="hidden" name="id" value={v.id} /><input type="hidden" name="dir" value="up" /></ActionForm>}
                  {i < videos.length - 1 && <ActionForm action={moveProductVideo} submitLabel="↓ Down" buttonClass={small} className="flex items-center"><input type="hidden" name="id" value={v.id} /><input type="hidden" name="dir" value="down" /></ActionForm>}
                  <ActionForm action={removeProductVideo} submitLabel={v.approved ? "Remove" : "Turn down"} buttonClass="text-xs text-red-700 underline" confirmText={`Remove “${v.title}” from this product?`} className="flex items-center"><input type="hidden" name="id" value={v.id} /></ActionForm>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {videos.length < MAX_VIDEOS && (
        <ActionForm action={addProductVideo} submitLabel="Add video" resetOnOk className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <input type="hidden" name="productId" value={productId} />
          <div><label className="label" htmlFor="vurl">Video link</label><input id="vurl" name="url" required maxLength={600} placeholder="https://youtu.be/…" className="input" /></div>
          <div><label className="label" htmlFor="vtitle">Title <span className="font-normal normal-case">(optional)</span></label><input id="vtitle" name="title" maxLength={80} placeholder="How to cook ragi noodles" className="input" /></div>
        </ActionForm>
      )}
    </section>
  );
}
