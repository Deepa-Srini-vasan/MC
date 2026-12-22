"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useT } from "@/i18n/client";
import type { TKey } from "@/i18n/types";
import { fold, polygonCss, turnPath, type Pt } from "@/lib/content/pageCurl";
import { FRIENDS_ON, STORY_PAGES, pictureOf, type FriendId, type PageId } from "./storyPages";

const N = STORY_PAGES.length;
const TURN_MS = 900; // a page turned by a click or key
const SETTLE_MS = 380; // a dragged page finishing (or falling back) after release

/**
 * Until a picture is added, each page shows a different part of the millet-world background
 * (one of the user's own pictures), so the book still looks finished.
 */
const standIn = (name: string) => {
  let h = 7;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 9973;
  return `${(h * 37) % 100}% ${(h * 61) % 100}%`;
};

/**
 * A page in the middle of turning. `s` is the page whose front (words on wide screens, the whole page on
 * phones) is lifting; its corner (outer edge, top or bottom: cy) is at `p`, in pixels on the turning page
 * with the spine at x = 0. p.x = W: lying flat on the right; p.x = −W: fully turned over to the left.
 */
type Turn = { s: number; cy: number; p: Pt };
type Press = { x: number; y: number; s: number; cy: number; startX: number; dragging: boolean; scale: number };

export function StoryBook({ pics }: { pics: string[] }) {
  const t = useT();
  const has = new Set(pics);
  const [at, setAt] = useState(0); // wide: the open spread; narrow: the page on top
  const [turn, setTurn] = useState<Turn | null>(null);
  const [wide, setWide] = useState(true);
  const [size, setSize] = useState({ W: 0, H: 0 }); // the turning page, in pixels
  const book = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const press = useRef<Press | null>(null);
  const anim = useRef(0); // running animation frame, 0 = none
  const hovering = useRef(false);
  const reduce = useRef(false);
  const last = N - 1;

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const rm = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => { setWide(mq.matches); reduce.current = rm.matches; };
    on();
    mq.addEventListener("change", on);
    rm.addEventListener("change", on);
    return () => { mq.removeEventListener("change", on); rm.removeEventListener("change", on); cancelAnimationFrame(anim.current); };
  }, []);
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ W: el.clientWidth, H: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [wide]);

  /** Moves the corner along `path` (t: 0 → 1) over `ms`, then lands on page `land`. */
  function animate(s: number, cy: number, path: (k: number) => Pt, ms: number, land: number) {
    cancelAnimationFrame(anim.current);
    if (reduce.current || ms <= 0) { setTurn(null); setAt(land); anim.current = 0; return; }
    const t0 = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / ms);
      if (k >= 1) { anim.current = 0; setTurn(null); setAt(land); return; }
      setTurn({ s, cy, p: path(k) });
      anim.current = requestAnimationFrame(tick);
    };
    anim.current = requestAnimationFrame(tick);
  }
  const busy = () => anim.current !== 0 || !!press.current?.dragging;

  /** Turns one page with the hand-lifted arc (buttons, keys, taps). */
  function go(dir: 1 | -1) {
    if (busy() || !size.W) return;
    const { W, H } = size;
    if (dir === 1 && at < last) animate(at, H, (k) => turnPath(k, W, -W, H, H), TURN_MS, at + 1);
    if (dir === -1 && at > 0) animate(at - 1, H, (k) => turnPath(k, -W, W, H, H), TURN_MS, at - 1);
  }
  function jump(to: number) {
    cancelAnimationFrame(anim.current);
    anim.current = 0;
    setTurn(null);
    setAt(Math.max(0, Math.min(last, to)));
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowRight" || e.key === "PageDown") { e.preventDefault(); go(1); }
    else if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); go(-1); }
    else if (e.key === "Home") { e.preventDefault(); jump(0); }
    else if (e.key === "End") { e.preventDefault(); jump(last); }
  }

  /** The pointer in turning-page pixels (spine at x = 0). */
  function local(e: React.PointerEvent): Pt | null {
    const r = frame.current?.getBoundingClientRect();
    return r ? { x: e.clientX - r.left, y: e.clientY - r.top } : null;
  }

  function onDown(e: React.PointerEvent) {
    if ((e.target as HTMLElement).closest("a,button") || anim.current) return;
    const q = local(e);
    if (!q || !size.W) return;
    const { W, H } = size;
    const forward = wide ? q.x >= 0 : q.x > W * 0.35;
    if (forward ? at >= last : at <= 0) { press.current = null; return; }
    const cy = q.y < H / 2 ? 0 : H;
    // On a phone a full turn needs twice the page's width, so the corner moves twice as far as the finger.
    press.current = { x: q.x, y: q.y, s: forward ? at : at - 1, cy, startX: forward ? W : -W, dragging: false, scale: wide ? 1 : 2 };
    hovering.current = false;
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* not a live pointer */ }
  }

  function onMove(e: React.PointerEvent) {
    const q = local(e);
    if (!q || !size.W) return;
    const { W, H } = size;
    const pr = press.current;
    if (pr) {
      const dx = q.x - pr.x, dy = q.y - pr.y;
      if (!pr.dragging && Math.hypot(dx, dy) < 6) return;
      pr.dragging = true;
      setTurn({ s: pr.s, cy: pr.cy, p: { x: pr.startX + dx * pr.scale, y: pr.cy + dy } });
      return;
    }
    // Hovering a page corner with a mouse lifts it a little, inviting a turn.
    if (!wide || e.pointerType !== "mouse" || anim.current) return;
    const nearY = q.y < 70 ? 0 : q.y > H - 70 ? H : -1;
    const inward = nearY === 0 ? 26 : -26;
    if (nearY >= 0 && q.x > W - 70 && at < last) { hovering.current = true; setTurn({ s: at, cy: nearY, p: { x: W - 30, y: nearY + inward } }); }
    else if (nearY >= 0 && q.x < -W + 70 && at > 0) { hovering.current = true; setTurn({ s: at - 1, cy: nearY, p: { x: -W + 30, y: nearY + inward } }); }
    else if (hovering.current) { hovering.current = false; setTurn(null); }
  }

  function onUp() {
    const pr = press.current;
    press.current = null;
    if (!pr || !size.W) return;
    const { W } = size;
    if (!pr.dragging) { // a tap turns the page
      go(pr.startX > 0 ? 1 : -1);
      return;
    }
    const cur = turn?.p ?? { x: pr.startX, y: pr.cy };
    const toLeft = cur.x < 0; // let go past the spine and the page falls over; before it, back it goes
    const from = { ...cur }, target = { x: toLeft ? -W : W, y: pr.cy };
    const ms = SETTLE_MS * Math.max(0.3, Math.abs(target.x - from.x) / (2 * W)) + 120;
    animate(pr.s, pr.cy, (k) => {
      const ease = 1 - (1 - k) ** 3;
      return { x: from.x + (target.x - from.x) * ease, y: from.y + (target.y - from.y) * ease };
    }, ms, toLeft ? pr.s + 1 : pr.s);
  }
  function onLeave() {
    if (hovering.current && !press.current) { hovering.current = false; setTurn(null); }
  }

  const links = (
    <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm font-bold">
      <Link href="/c/all" className="text-[#3b5a24] underline-offset-2 hover:underline">{t("story.shopLink")}</Link>
      <Link href="/play" className="text-[#3b5a24] underline-offset-2 hover:underline">{t("story.gameLink")}</Link>
    </div>
  );

  const { W, H } = size;

  /** A printed picture, or (until it arrives) part of the millet-world background. */
  const print = (name: string, className: string) =>
    has.has(name) ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={`/story/${name}.webp`} alt="" className={`nfz-print object-cover ${className}`} draggable={false} />
    ) : (
      <div className={`nfz-print bg-[url('/world/bg-1200.webp')] bg-[length:260%] ${className}`} style={{ backgroundPosition: standIn(name) }} aria-hidden />
    );

  const picture = (id: PageId, side: "left" | "top") => {
    const friends = FRIENDS_ON[id];
    return (
      <div className={`nfz-paper relative h-full w-full overflow-hidden ${side === "left" ? "rounded-l-[3px] p-[5.5%]" : "rounded-t-[3px] px-3 pt-3"}`}>
        <div className="relative h-full w-full overflow-hidden rounded-[2px] shadow-[inset_0_0_0_1px_rgba(60,40,20,.1)]">
          {print(pictureOf(id), "h-full w-full")}
          {friends && (
            <div className="absolute inset-0 grid grid-rows-[auto_1fr] p-[5%]">
              <p className="justify-self-center rounded-full bg-[#f6efe0]/90 px-4 py-1 font-display text-base font-bold text-[#3b5a24] shadow-sm sm:text-xl">{t("story.friendsTitle")}</p>
              <div className={`grid place-content-center gap-x-[6%] gap-y-[4%] ${side === "left" ? "grid-cols-2" : "grid-cols-5"}`}>
                {friends.map((f, k) => (
                  <div key={f} className={`grid justify-items-center gap-1 ${side === "left" && k === 4 ? "col-span-2" : ""}`}>
                    <div className={`overflow-hidden rounded-full bg-[#f6efe0] shadow-[0_0_0_3px_rgba(246,239,224,.95),0_3px_8px_rgba(40,25,10,.3)] ${side === "left" ? "size-[min(7.5rem,11vw)]" : "size-12"}`}>
                      {print(`friend-${f}`, "h-full w-full")}
                    </div>
                    {side === "left" && <p className="rounded bg-[#f6efe0]/90 px-2 text-xs font-bold text-[#3b2a16]">{t(`story.friends.${f}.name` as TKey)}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="nfz-print-grain pointer-events-none absolute inset-0" aria-hidden />
        </div>
        {side === "left" && <div className="pointer-events-none absolute inset-0" style={GUTTER_LEFT} aria-hidden />}
      </div>
    );
  };

  /** One friend on a friends page: name and grain, who they are, what they love. */
  const friendRow = (f: FriendId) => {
    const grain = t(`story.friends.${f}.grain` as TKey);
    return (
      <div key={f} className="border-b border-[#8a6a3e]/20 pb-[.45em] last:border-0">
        <p className="font-display font-bold text-[#3b5a24]">
          {t(`story.friends.${f}.name` as TKey)}
          {grain && <span className="font-medium text-[#8a6a3e]"> ({grain})</span>}
        </p>
        <p className="text-[.86em] leading-snug">{t(`story.friends.${f}.who` as TKey)}</p>
        <p className="text-[.8em] italic leading-snug text-[#6b5638]">{t("story.loves", { x: t(`story.friends.${f}.loves` as TKey) })}</p>
      </div>
    );
  };

  const words = (i: number, side: "right" | "bottom") => {
    const id = STORY_PAGES[i];
    const wideSide = side === "right";
    const friends = FRIENDS_ON[id];
    const big = wideSide ? Math.max(15, Math.min(24, W * 0.046)) : 16.5;
    return (
      <div className={`nfz-paper relative flex w-full flex-col overflow-hidden ${wideSide ? "h-full rounded-r-[3px] px-[8%] py-[7%]" : "min-h-0 flex-1 rounded-b-[3px] px-5 py-3"}`}>
        {wideSide && <div className="pointer-events-none absolute inset-0" style={GUTTER_RIGHT} aria-hidden />}
        <Fit max={friends ? big * 0.82 : big} min={wideSide ? 12 : 12.5} fitKey={`${id}|${W}|${H}|${t("story.title")}`} className="relative">
          {id === "cover" ? (
            <div className="grid gap-[.7em] text-center">
              <h2 className="font-display text-[1.6em] font-bold leading-tight text-[#3b5a24]">{t("story.pages.cover")}</h2>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/deco-underline.webp" alt="" className="nfz-print mx-auto h-[1.1em] w-auto opacity-90" draggable={false} />
              <p className="font-display text-[1.05em] font-semibold italic text-[#8a4a1e]">{t("story.subtitle")}</p>
              <p className="text-[.7em] font-semibold uppercase tracking-[.14em] text-[#8a6a3e]">{t("story.byline")}</p>
              <p className="text-[.62em] italic text-[#8a7559]">{t("story.tapHint")} →</p>
            </div>
          ) : friends ? (
            <div className="grid gap-[.45em] text-left text-[#2e2820]">
              {!wideSide && <p className="text-center font-display text-[1.1em] font-bold text-[#3b5a24]">{t("story.friendsTitle")}</p>}
              {friends.map(friendRow)}
            </div>
          ) : (
            <div className="grid gap-[.65em] text-center font-display font-medium leading-relaxed text-[#2e2820]">
              <Rich text={t(`story.pages.${id}` as TKey)} />
              {id === "back" && (
                <div className="mt-[.3em] grid justify-items-center gap-[.5em]">
                  <p className="text-[1.05em] font-semibold italic text-[#8a4a1e]">{t("story.subtitle")}</p>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/brand/nutri-foodzee-logo.webp" alt="Nutri Foodzee" className="h-[2.2em] w-auto" draggable={false} />
                  <button type="button" onClick={() => jump(0)} className="rounded-full bg-[#3b5a24] px-5 py-2 font-sans text-sm font-bold text-[#f6efe0] shadow-[0_1px_0_rgba(0,0,0,.15)] hover:bg-[#33501f]">{t("story.again")}</button>
                  {wideSide && <div className="font-sans">{links}</div>}
                </div>
              )}
            </div>
          )}
        </Fit>
        {i > 0 && <p className="relative mt-2 text-center font-display text-xs italic text-[#8a7559]">{i + 1}</p>}
      </div>
    );
  };

  /**
   * A whole page on a phone: picture above, words below, bound on the left edge. The words take the room
   * they need (up to a limit) and the picture fills what is left, so long pages stay readable.
   */
  const phonePage = (i: number) => {
    const friends = !!FRIENDS_ON[STORY_PAGES[i]];
    return (
      <div className="absolute inset-0 grid grid-rows-[minmax(0,1fr)_auto] overflow-hidden rounded-[3px]">
        {picture(STORY_PAGES[i], "top")}
        <div className="flex flex-col" style={{ minHeight: H * (friends ? 0.6 : 0.4), maxHeight: H * (friends ? 0.84 : 0.66) }}>
          {words(i, "bottom")}
        </div>
        <div className="pointer-events-none absolute inset-0" style={BINDING} aria-hidden />
      </div>
    );
  };

  // ---- the curl: the flat part, the flipped-over flap with its back showing, and the shadows ----
  const f = turn && W ? fold(turn.p, W, H, turn.cy) : null;
  const band = f ? Math.max(14, Math.min(110, f.pull * 0.38)) : 0;
  const frontFace = turn ? (wide ? words(turn.s, "right") : phonePage(turn.s)) : null;
  const backFace = turn ? (wide ? picture(STORY_PAGES[turn.s + 1], "left") : <div className="nfz-paper absolute inset-0 rounded-[3px]" />) : null;
  const under = turn ? turn.s + 1 : at; // the page revealed under the lifting one
  const curl = turn && f && (
    <>
      {/* The page below, darkened where the lifted paper shades it */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <Strip at={f.mid} dir={f.normal} width={band * 0.9} W={W} H={H} background="linear-gradient(to bottom, rgba(30,18,8,.42), rgba(30,18,8,.16) 35%, rgba(30,18,8,0))" />
      </div>
      {/* The part of the page still lying flat */}
      <div className="pointer-events-none absolute inset-0" style={{ clipPath: polygonCss(f.front) }}>
        <div className="absolute inset-0">{frontFace}</div>
        <Strip at={f.mid} dir={{ x: -f.normal.x, y: -f.normal.y }} width={band * 0.5} W={W} H={H} background="linear-gradient(to bottom, rgba(45,28,12,.2), rgba(45,28,12,0))" />
      </div>
      {/* The flap: the back of the page, folded over, with a soft shadow on what it lies on */}
      <div className="pointer-events-none absolute inset-0 [filter:drop-shadow(0_2px_5px_rgba(40,25,10,.3))_drop-shadow(0_10px_18px_rgba(40,25,10,.16))]">
        <div
          className="absolute left-0 top-0 overflow-hidden"
          style={{ width: W, height: H, transformOrigin: "0 0", transform: `matrix(${f.matrix.join(",")})`, clipPath: polygonCss(f.flapBack) }}
        >
          {backFace}
          <Strip
            at={{ x: W - f.mid.x, y: f.mid.y }}
            dir={{ x: -f.normal.x, y: f.normal.y }}
            width={band}
            W={W}
            H={H}
            background="linear-gradient(to bottom, rgba(30,18,8,.34), rgba(30,18,8,.1) 22%, rgba(255,251,242,.28) 52%, rgba(255,251,242,0))"
          />
        </div>
      </div>
    </>
  );

  // How thick the stacks of page edges look on each side.
  const edge = (pages: number) => (pages <= 0 ? 0 : Math.min(9, 2 + pages * 0.8));
  const leftEdge = edge(at), rightEdge = edge(last - at);

  return (
    <div className="grid justify-items-center gap-5">
      <div
        ref={book}
        tabIndex={0}
        role="group"
        aria-roledescription="book"
        aria-label={t("story.bookLabel")}
        onKeyDown={onKey}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => { press.current = null; setTurn(null); }}
        onPointerLeave={onLeave}
        className={`relative cursor-grab touch-pan-y select-none outline-none active:cursor-grabbing focus-visible:ring-4 focus-visible:ring-leaf-600 focus-visible:ring-offset-8 focus-visible:ring-offset-paper ${
          wide ? "my-3 aspect-[16/10.5] w-[calc(100%-2.5rem)] max-w-[1000px]" : "my-2 ml-3 aspect-[3/5] w-[calc(100%-2.75rem)] max-w-[400px]"
        }`}
      >
        {/* Cloth-covered board under the pages, resting on the table */}
        <div
          className={`nfz-cloth absolute rounded-[7px] shadow-[0_1px_1px_rgba(0,0,0,.25),0_14px_26px_-12px_rgba(40,25,10,.5),0_46px_70px_-40px_rgba(40,25,10,.6),inset_0_1px_0_rgba(255,240,220,.12),inset_0_-2px_3px_rgba(0,0,0,.2)] ${
            wide ? "-inset-x-4 -bottom-5 -top-3 sm:-inset-x-5" : "-bottom-4 -left-5 -right-3 -top-2"
          }`}
          aria-hidden
        />
        {wide && <div className="absolute -bottom-5 -top-3 left-1/2 w-8 -translate-x-1/2" style={SPINE} aria-hidden />}

        {wide ? (
          <>
            {/* Stacks of page edges: thicker on whichever side has more pages */}
            {leftEdge > 0 && <div className="nfz-page-edges absolute bottom-[-2px] top-[2px] rounded-l-[3px] transition-all duration-700" style={{ left: -leftEdge, width: leftEdge + 4 }} aria-hidden />}
            {rightEdge > 0 && <div className="nfz-page-edges absolute bottom-[-2px] top-[2px] rounded-r-[3px] transition-all duration-700" style={{ right: -rightEdge, width: rightEdge + 4 }} aria-hidden />}
            <div className="nfz-page-edges absolute -bottom-[5px] left-0 h-[7px] rounded-bl-[3px] [--edge-dir:0deg]" style={{ marginLeft: -leftEdge, width: `calc(50% + ${leftEdge}px)` }} aria-hidden />
            <div className="nfz-page-edges absolute -bottom-[5px] right-0 h-[7px] rounded-br-[3px] [--edge-dir:0deg]" style={{ marginRight: -rightEdge, width: `calc(50% + ${rightEdge}px)` }} aria-hidden />

            <div className="absolute inset-y-0 left-0 w-1/2">{picture(STORY_PAGES[turn ? turn.s : at], "left")}</div>
            <div ref={frame} className="absolute inset-y-0 right-0 w-1/2">
              <div className="absolute inset-0">{words(under, "right")}</div>
              {curl}
            </div>
            <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-[rgba(40,25,10,.22)]" aria-hidden />
          </>
        ) : (
          <>
            {/* The pages still to read, seen from the side and below */}
            {rightEdge > 0 && <div className="nfz-page-edges absolute bottom-[-2px] top-[3px] rounded-r-[3px] transition-all duration-700" style={{ right: -rightEdge, width: rightEdge + 4 }} aria-hidden />}
            <div className="nfz-page-edges absolute -bottom-[5px] left-0 h-[7px] rounded-b-[3px] [--edge-dir:0deg]" style={{ width: `calc(100% + ${rightEdge}px)` }} aria-hidden />
            <div ref={frame} className="absolute inset-0 shadow-[0_1px_2px_rgba(40,25,10,.2)]">
              {phonePage(Math.min(last, under))}
              {curl}
            </div>
          </>
        )}
      </div>

      <div className="flex w-full max-w-[440px] items-center justify-between gap-3">
        <button type="button" onClick={() => go(-1)} disabled={at === 0} className="btn-ghost rounded-full px-4 disabled:opacity-40" aria-label={t("story.prev")}>
          ← <span className="hidden sm:inline">{t("story.prev")}</span>
        </button>
        <p className="font-display text-sm italic tabular-nums text-ink-soft" aria-live="polite">{t("story.pageOf", { n: at + 1, total: N })}</p>
        <button type="button" onClick={() => go(1)} disabled={at === last} className="btn-primary rounded-full px-4 disabled:opacity-40" aria-label={t("story.next")}>
          <span className="hidden sm:inline">{t("story.next")}</span> →
        </button>
      </div>
      {/* On phones the ending's links sit under the book, where there is room for them */}
      {!wide && at === last && links}
    </div>
  );
}

/** Story text: a line break starts a new paragraph, **bold** and *italic* as marked. */
function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split("\n").map((para, i) => (
        <p key={i}>
          {para.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/).map((bit, j) =>
            bit.startsWith("**") ? <strong key={j} className="font-bold text-[#3b5a24]">{bit.slice(2, -2)}</strong>
            : bit.startsWith("*") && bit.length > 1 ? <em key={j}>{bit.slice(1, -1)}</em>
            : bit,
          )}
        </p>
      ))}
    </>
  );
}

/**
 * Fills the space it is given: starts the text at `max` pixels and shrinks it until it fits, so long pages
 * (and longer languages) never spill off the paper. Measured again only when `fitKey` changes.
 */
function Fit({ max, min, fitKey, className, children }: { max: number; min: number; fitKey: string; className?: string; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const done = useRef("");
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => {
      let px = max;
      el.style.fontSize = `${px}px`;
      while (px > min && el.scrollHeight > el.clientHeight + 1) {
        px -= 0.5;
        el.style.fontSize = `${px}px`;
      }
    };
    const key = `${fitKey}|${max}|${el.clientWidth}x${el.clientHeight}`;
    if (done.current !== key) { done.current = key; fit(); }
    let live = true;
    document.fonts?.ready.then(() => { if (live) fit(); });
    return () => { live = false; };
  }, [fitKey, max, min]);
  return (
    <div ref={box} className={`flex min-h-0 flex-1 flex-col overflow-hidden ${className ?? ""}`} style={{ fontSize: max }}>
      <div className="my-auto">{children}</div>
    </div>
  );
}

/**
 * A shaded band lying along the fold: one long edge on the fold line through `at`, reaching `width`
 * pixels in direction `dir`, with `background` running away from the fold.
 */
function Strip({ at, dir, width, W, H, background }: { at: Pt; dir: Pt; width: number; W: number; H: number; background: string }) {
  const L = 2 * Math.hypot(W, H) + 40;
  const angle = Math.atan2(-dir.x, dir.y);
  return (
    <div
      className="pointer-events-none absolute"
      style={{ left: at.x - L / 2, top: at.y, width: L, height: width, transformOrigin: `${L / 2}px 0`, transform: `rotate(${angle}rad)`, background }}
      aria-hidden
    />
  );
}

// ---- Light and shadow on the paper (all matte: soft, no shine) ----
const INK = "45,28,12";
const PAPER_LIGHT = "255,251,242";
/** A left page curving down into the spine: a dark fold, a soft lift of light, and a darker outer edge. */
const GUTTER_LEFT: React.CSSProperties = {
  background: `linear-gradient(to left, rgba(${INK},.34), rgba(${INK},.14) 3.5%, rgba(${INK},0) 13%, rgba(${PAPER_LIGHT},.22) 19%, rgba(${PAPER_LIGHT},0) 28%), linear-gradient(to right, rgba(${INK},.09), rgba(${INK},0) 5%)`,
};
const GUTTER_RIGHT: React.CSSProperties = {
  background: `linear-gradient(to right, rgba(${INK},.30), rgba(${INK},.12) 3.5%, rgba(${INK},0) 13%, rgba(${PAPER_LIGHT},.22) 19%, rgba(${PAPER_LIGHT},0) 28%), linear-gradient(to left, rgba(${INK},.08), rgba(${INK},0) 5%)`,
};
/** On phones the page is bound on its left edge. */
const BINDING: React.CSSProperties = {
  background: `linear-gradient(to right, rgba(${INK},.30), rgba(${INK},.1) 2.5%, rgba(${INK},0) 8%, rgba(${PAPER_LIGHT},.2) 11%, rgba(${PAPER_LIGHT},0) 16%), linear-gradient(to left, rgba(${INK},.07), rgba(${INK},0) 4%)`,
};
/** The cloth spine of the cover, dipping into the middle of the open book. */
const SPINE: React.CSSProperties = {
  background: "linear-gradient(to right, rgba(0,0,0,0), rgba(0,0,0,.28) 45%, rgba(0,0,0,.28) 55%, rgba(0,0,0,0))",
};
