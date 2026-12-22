import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanTitle, embedUrl, moveInList, parseVideoUrl, thumbUrl, watchUrl } from "@/lib/catalog/productVideoRules";

test("YouTube links", () => {
  for (const l of ["https://youtu.be/dQw4w9WgXcQ?si=abc", "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10", "youtube.com/shorts/dQw4w9WgXcQ", "https://m.youtube.com/embed/dQw4w9WgXcQ", "https://www.youtube.com/live/dQw4w9WgXcQ"]) {
    assert.deepEqual(parseVideoUrl(l), { provider: "YOUTUBE", ref: "dQw4w9WgXcQ" }, l);
  }
  assert.ok("error" in parseVideoUrl("https://www.youtube.com/@nutrifoodzee"));
  assert.ok("error" in parseVideoUrl("https://youtu.be/short"));
  const v = { provider: "YOUTUBE" as const, ref: "dQw4w9WgXcQ" };
  assert.match(embedUrl(v), /^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?autoplay=1/);
  assert.equal(thumbUrl(v), "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
});

test("Vimeo and files", () => {
  assert.deepEqual(parseVideoUrl("https://vimeo.com/76979871"), { provider: "VIMEO", ref: "76979871" });
  assert.deepEqual(parseVideoUrl("https://vimeo.com/76979871/abc123def0"), { provider: "VIMEO", ref: "76979871:abc123def0" });
  assert.deepEqual(parseVideoUrl("https://player.vimeo.com/video/76979871?h=abc123def0"), { provider: "VIMEO", ref: "76979871:abc123def0" });
  assert.equal(embedUrl({ provider: "VIMEO", ref: "76979871:abc123def0" }), "https://player.vimeo.com/video/76979871?autoplay=1&dnt=1&h=abc123def0");
  assert.equal(watchUrl({ provider: "VIMEO", ref: "76979871:abc123def0" }), "https://vimeo.com/76979871/abc123def0");
  assert.deepEqual(parseVideoUrl("https://cdn.example.com/v/ragi.mp4"), { provider: "MP4", ref: "https://cdn.example.com/v/ragi.mp4" });
  assert.ok("error" in parseVideoUrl("http://cdn.example.com/v/ragi.mp4"));
  assert.ok("error" in parseVideoUrl("https://example.com/page"));
  assert.ok("error" in parseVideoUrl("javascript:alert(1)"));
  assert.ok("error" in parseVideoUrl("not a link at all"));
});

test("title and order", () => {
  assert.equal(cleanTitle("  How to   cook ", "Ragi noodles"), "How to cook");
  assert.equal(cleanTitle("", "Ragi noodles"), "Ragi noodles: video");
  const l = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.deepEqual(moveInList(l, "b", "up").map((x) => x.id), ["b", "a", "c"]);
  assert.deepEqual(moveInList(l, "c", "down").map((x) => x.id), ["a", "b", "c"]);
});
