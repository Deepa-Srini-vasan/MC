/**
 * The story, in reading order: front cover, sixteen spreads, two "meet the friends" pages, back cover.
 * Each page has a picture public/story/<picture>.webp (both friends pages share friends-bg.webp).
 */
export const STORY_PAGES = [
  "cover",
  "s01", "s02", "s03", "s04", "s05", "s06", "s07", "s08",
  "s09", "s10", "s11", "s12", "s13", "s14", "s15", "s16",
  "friends1", "friends2",
  "back",
] as const;
export type PageId = (typeof STORY_PAGES)[number];

/** The friends on the "meet the friends" pages, in order; portraits are public/story/friend-<id>.webp. */
export const FRIENDS = ["milli", "ragi", "cholam", "thinai", "samai", "varagu", "kambu", "berry", "nana", "buzzy"] as const;
export type FriendId = (typeof FRIENDS)[number];

/** Which friends each friends page shows. */
export const FRIENDS_ON: Partial<Record<PageId, readonly FriendId[]>> = {
  friends1: FRIENDS.slice(0, 5),
  friends2: FRIENDS.slice(5),
};

export const pictureOf = (id: PageId): string => (id.startsWith("friends") ? "friends-bg" : id);

/** Every picture the book can use. */
export const STORY_FILES: string[] = [...new Set(STORY_PAGES.map(pictureOf)), ...FRIENDS.map((f) => `friend-${f}`)];
