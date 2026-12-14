import { ActionForm } from "../ActionForm";
import { LibraryPicker, type PickerItem } from "../../media/LibraryPicker";
import { uploadProductPhoto, setProductPhotoFromLibrary, removeProductPhoto, toggleProductVisibility, duplicateProduct, deleteProduct } from "../../../catalogActions";

/** Photo, visibility, duplicate and delete controls shown above the product form. */
export function CatalogPanel({
  product: p,
  orderLines,
  batches,
  schedule,
  library = [],
}: {
  product: { id: string; name: string; imageUrl: string | null; imageColor: string; isActive: boolean };
  orderLines: number;
  batches: number;
  /** When switched on but outside its go-live / hide-on window. */
  schedule?: "scheduled" | "ended" | null;
  /** Media library pictures for "Choose from library". */
  library?: PickerItem[];
}) {
  return (
    <div className="grid gap-4 md:grid-cols-[1.3fr_1fr]">
      <section className="card grid gap-3 p-5" aria-labelledby="photo-h">
        <h2 id="photo-h" className="font-bold">Product photo</h2>
        <div className="flex flex-wrap items-start gap-4">
          {p.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={p.imageUrl} alt={`Current photo of ${p.name}`} className="h-28 w-28 rounded-lg border border-line object-cover" />
          ) : (
            <div className="grid h-28 w-28 place-items-center rounded-lg text-center text-xs font-semibold text-white/90" style={{ background: p.imageColor }}>
              No photo<br />(illustration)
            </div>
          )}
          <div className="grid min-w-0 flex-1 gap-2">
            <ActionForm action={uploadProductPhoto} reset className="grid gap-2">
              <input type="hidden" name="id" value={p.id} />
              <label className="label" htmlFor="photo">{p.imageUrl ? "Replace photo" : "Upload a photo"}</label>
              <input
                id="photo" name="photo" type="file" required accept="image/jpeg,image/png,image/webp" aria-describedby="photo-help"
                className="block w-full text-sm file:mr-3 file:rounded-lg file:border file:border-line file:bg-white file:px-3 file:py-2 file:text-sm file:font-semibold"
              />
              <p id="photo-help" className="text-xs text-ink-soft">JPG, PNG or WebP, up to 5 MB. A square photo on a plain background looks best.</p>
              <button className="btn-primary justify-self-start">Upload</button>
            </ActionForm>
            <ActionForm action={setProductPhotoFromLibrary} className="grid gap-2 border-t border-line pt-2">
              <input type="hidden" name="id" value={p.id} />
              <LibraryPicker items={library} name="picture" label="…or choose from the media library" />
              <button className="btn-ghost justify-self-start px-4 py-2">Use this picture</button>
            </ActionForm>
            {p.imageUrl && (
              <ActionForm action={removeProductPhoto} confirm="Remove this photo? The store will show the illustration instead.">
                <input type="hidden" name="id" value={p.id} />
                <button className="text-sm text-red-700 underline">Remove photo</button>
              </ActionForm>
            )}
          </div>
        </div>
      </section>

      <section className="card grid content-start gap-4 p-5" aria-labelledby="actions-h">
        <h2 id="actions-h" className="font-bold">Product actions</h2>
        <ActionForm action={toggleProductVisibility} className="grid gap-1">
          <input type="hidden" name="id" value={p.id} />
          <button className={p.isActive ? "btn-ghost" : "btn-primary"}>{p.isActive ? "Hide from store" : "Make live on store"}</button>
          <p className="text-xs text-ink-soft">{!p.isActive ? "Hidden: customers can't find or buy it." : schedule === "scheduled" ? "Switched on, and appears on the store at its “Go live on” time (see the schedule below)." : schedule === "ended" ? "Switched on, but its “Hide on” time has passed, so customers can't see it. Clear or move the date below to bring it back." : "Customers can see and buy this product."}</p>
        </ActionForm>
        <ActionForm action={duplicateProduct} confirm={`Make a hidden copy of “${p.name}” with all its pack sizes?`} className="grid gap-1">
          <input type="hidden" name="id" value={p.id} />
          <button className="btn-ghost">Duplicate product</button>
          <p className="text-xs text-ink-soft">Copies details and pack sizes (SKUs get “-COPY”). Stock is not copied.</p>
        </ActionForm>
        {orderLines > 0 ? (
          <p className="text-xs text-ink-soft">
            This product has been ordered, quoted or subscribed to, so it can&apos;t be deleted. Hide it instead to stop selling it.
          </p>
        ) : (
          <ActionForm
            action={deleteProduct}
            confirm={`Permanently delete “${p.name}”${batches ? `, its ${batches} stock batch${batches === 1 ? "" : "es"}` : ""} and its reviews? This can't be undone.`}
            className="grid gap-1"
          >
            <input type="hidden" name="id" value={p.id} />
            <button className="btn-ghost text-red-700 hover:border-red-400">Delete product</button>
          </ActionForm>
        )}
      </section>
    </div>
  );
}
