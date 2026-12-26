/** Small product photo for an order line. Products without a photo get a coloured tile with their first letter. */
export type OrderPhoto = { name: string; imageUrl: string | null; imageColor: string; qty?: number };

export function ItemPhoto({ photo, className = "h-12 w-12" }: { photo: OrderPhoto; className?: string }) {
  if (photo.imageUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={photo.imageUrl} alt={photo.name} title={photo.name} loading="lazy" className={`shrink-0 rounded-lg border border-line bg-white object-cover ${className}`} />;
  }
  return (
    <span role="img" aria-label={photo.name} title={photo.name} className={`grid shrink-0 place-items-center rounded-lg border border-line font-bold text-white ${className}`} style={{ background: photo.imageColor }}>
      {photo.name.replace(/^\d+\s*/, "").charAt(0)}
    </span>
  );
}

/** Up to three photos of an order's products, then "+2" for the rest. */
export function ItemPhotos({ photos }: { photos: OrderPhoto[] }) {
  const shown = photos.slice(0, 3);
  return (
    <span className="flex items-center gap-1">
      {shown.map((p, i) => (
        <span key={i} className="relative shrink-0">
          <ItemPhoto photo={p} className="h-10 w-10" />
          {(p.qty ?? 1) > 1 && <span className="tnum absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-leaf-700 px-1 text-[10px] font-bold leading-none text-white">{p.qty}</span>}
        </span>
      ))}
      {photos.length > shown.length && <span className="tnum text-xs font-semibold text-ink-soft">+{photos.length - shown.length}</span>}
    </span>
  );
}
