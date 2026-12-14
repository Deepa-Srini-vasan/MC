import { db } from "@/lib/db";
import { moderateReview } from "../../actions";
import { pageGuard } from "../guard";

export const metadata = { title: "Reviews" };

export default async function Reviews() {
  await pageGuard("reviews");
  const reviews = await db.review.findMany({ orderBy: [{ approved: "asc" }, { createdAt: "desc" }], include: { product: true, user: true, photos: true }, take: 200 });
  return (
    <div className="grid gap-5">
      <h1 className="text-2xl font-bold">Reviews</h1>
      {reviews.length === 0 && <p className="text-ink-soft">No reviews yet. Reviews customers write appear here for approval.</p>}
      <ul className="grid gap-3">
        {reviews.map((r) => (
          <li key={r.id} className={`card grid gap-2 p-4 ${r.approved ? "" : "border-l-4 border-l-grain-500"}`}>
            <div className="flex flex-wrap justify-between gap-2 text-sm">
              <span><b>{r.product.name}</b> · <span className="text-grain-600">{"★".repeat(r.rating)}</span> · {r.user.name ?? r.user.phone}</span>
              <span className="text-xs text-ink-faint">{r.createdAt.toLocaleDateString("en-IN")} · {r.approved ? "Published" : "Waiting for approval"}</span>
            </div>
            {r.title && <p className="font-semibold">{r.title}</p>}
            <p className="text-sm text-ink-soft">{r.body}</p>
            {r.verifiedPurchase ? <span className="text-xs font-semibold text-leaf-700">✓ Verified purchase</span> : <span className="text-xs text-ink-faint">Not a verified buyer</span>}
            {r.photos.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {r.photos.map((ph) => (
                  <div key={ph.id} className="grid gap-1">
                    <a href={`/api/media/${ph.fileName}`} target="_blank" className="h-24 w-24 overflow-hidden rounded-lg border border-line">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`/api/media/${ph.fileName}`} alt="Review photo" className="h-full w-full object-cover" />
                    </a>
                    <form action={moderateReview}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="photoId" value={ph.id} /><input type="hidden" name="op" value="remove-photo" />
                      <button className="text-xs text-red-700 underline">Remove photo</button></form>
                  </div>
                ))}
              </div>
            )}
            {/* One form per button: the clicked button's own name/value is not sent with server actions. */}
            <div className="flex gap-2">
              {!r.approved && (
                <form action={moderateReview}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="op" value="approve" />
                  <button className="btn-primary py-1.5">Approve</button></form>
              )}
              <form action={moderateReview}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="op" value="delete" />
                <button className="btn-ghost py-1.5 text-red-700">Delete</button></form>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
