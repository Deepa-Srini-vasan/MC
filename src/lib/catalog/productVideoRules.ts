/**
 * Product video links (pure; tested in productVideo.test.ts). Videos are never uploaded here: staff paste a
 * YouTube or Vimeo link, or an https address of an MP4/WebM file. On the store nothing loads from YouTube or
 * Vimeo until the shopper presses play (privacy-friendly embeds: youtube-nocookie, Vimeo dnt=1).
 */

export type VideoProvider = "YOUTUBE" | "VIMEO" | "MP4";
export type VideoRef = { provider: VideoProvider; ref: string };
export const MAX_VIDEOS = 6;
export const TITLE_MAX = 80;

const YT_ID = /^[A-Za-z0-9_-]{11}$/;

/** Reads a pasted link; returns the provider and id, or an error message for staff. */
export function parseVideoUrl(input: string): VideoRef | { error: string } {
  const raw = input.trim();
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return { error: "That isn't a web address. Paste the video's link from YouTube or Vimeo." };
  }
  const host = u.hostname.toLowerCase().replace(/^(www\.|m\.|music\.)/, "");
  const parts = u.pathname.split("/").filter(Boolean);
  if (host === "youtu.be") return yt(parts[0]);
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (parts[0] === "watch") return yt(u.searchParams.get("v"));
    if (["shorts", "embed", "live", "v"].includes(parts[0] ?? "")) return yt(parts[1]);
    return { error: "Use the link of a single YouTube video (Share → Copy link), not a channel or playlist." };
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const i = parts[0] === "video" ? 1 : 0;
    const id = parts[i];
    if (!id || !/^\d{5,12}$/.test(id)) return { error: "Use the link of a single Vimeo video (vimeo.com/123456789)." };
    const hash = u.searchParams.get("h") ?? parts[i + 1];
    return { provider: "VIMEO", ref: hash && /^[a-f0-9]{6,20}$/i.test(hash) ? `${id}:${hash}` : id };
  }
  if (/\.(mp4|webm)$/i.test(u.pathname)) {
    if (u.protocol !== "https:") return { error: "Video file links must start with https://" };
    if (raw.length > 500) return { error: "That link is too long" };
    return { provider: "MP4", ref: u.toString() };
  }
  return { error: "Paste a YouTube or Vimeo link, or the https address of an .mp4 or .webm file." };
}

function yt(id: string | null | undefined): VideoRef | { error: string } {
  return id && YT_ID.test(id) ? { provider: "YOUTUBE", ref: id } : { error: "That YouTube link doesn't contain a video id. Use Share → Copy link on the video." };
}

/** The player address loaded after the shopper presses play. */
export function embedUrl(v: VideoRef): string {
  if (v.provider === "YOUTUBE") return `https://www.youtube-nocookie.com/embed/${v.ref}?autoplay=1&rel=0&modestbranding=1&playsinline=1`;
  if (v.provider === "VIMEO") {
    const [id, hash] = v.ref.split(":");
    return `https://player.vimeo.com/video/${id}?autoplay=1&dnt=1${hash ? `&h=${hash}` : ""}`;
  }
  return v.ref;
}

/** A still image for the play button (YouTube only; others show the product's colour tile). */
export const thumbUrl = (v: VideoRef) => (v.provider === "YOUTUBE" ? `https://i.ytimg.com/vi/${v.ref}/hqdefault.jpg` : null);

/** Where staff can open the original. */
export function watchUrl(v: VideoRef) {
  if (v.provider === "YOUTUBE") return `https://www.youtube.com/watch?v=${v.ref}`;
  if (v.provider === "VIMEO") { const [id, hash] = v.ref.split(":"); return `https://vimeo.com/${id}${hash ? `/${hash}` : ""}`; }
  return v.ref;
}

export const PROVIDER_LABEL: Record<VideoProvider, string> = { YOUTUBE: "YouTube", VIMEO: "Vimeo", MP4: "Video file" };

export function cleanTitle(input: string, productName: string) {
  const t = input.trim().replace(/\s+/g, " ").slice(0, TITLE_MAX);
  return t || `${productName}: video`.slice(0, TITLE_MAX);
}

/** New order after moving one video up or down. */
export function moveInList<T extends { id: string }>(list: T[], id: string, dir: "up" | "down"): T[] {
  const i = list.findIndex((x) => x.id === id);
  const j = dir === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= list.length) return list;
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}
