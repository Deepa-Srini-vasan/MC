"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/client";
import type { TKey } from "@/i18n/types";
import type { FarmScene } from "@/lib/farm3d/scene";
import {
  CELL, CROPS, CROP_IDS, DAY_SECONDS, FIELDS, MILL, SAVE_KEY, TITLE_AT, UPGRADES, WORLD_H, WORLD_W,
  basketCount, buyField, buyUpgrade, cutterAt, dayGoal, loadSave, newGame, newSave, nextPrice, ownedCrops, priceOf,
  refreshOrders, regrowth, starsFor, startDay, stat, step, titleOf,
  type Basket, type CropId, type Game, type Order, type Prices, type Save, type UpgradeId,
} from "@/lib/content/milletHarvest";

/** Stand-in colours until the pictures (public/game/<name>.webp) are added. */
const CROP_TINT: Record<CropId, string> = { foxtail: "#e0ac2e", ragi: "#b0603c", jowar: "#e3c886", bajra: "#9aa765" };
const CROP_DARK: Record<CropId, string> = { foxtail: "#a8781a", ragi: "#7a3a22", jowar: "#b0924f", bajra: "#66733d" };
const FACTS = 8;
const TITLES = ["t1", "t2", "t3", "t4"] as const;
const UPS: UpgradeId[] = ["basket", "speed", "cutter"];

type Hud = { basket: Basket; cap: number; coins: number; dayTime: number; dayCoins: number; orders: Order[]; prices: Prices; day: number };
type Summary = { day: number; coins: number; goal: number; stars: number; orders: number };
type Particle = { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string };
type Floater = { x: number; y: number; text: string; life: number };

/** Small repeatable noise so the grass looks the same every visit. */
function noise(i: number) {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export function HarvestRun({ pics }: { pics: string[] }) {
  const t = useT();
  const cropName = useCallback((c: CropId) => t(`game.crops.${c}` as TKey), [t]);

  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const canvas3d = useRef<HTMLCanvasElement>(null);
  /** The 3D farm; "wait" while it loads, null when this device can't show 3D (the flat drawing is used then). */
  const scene = useRef<FarmScene | "wait" | null>("wait");
  const ground = useRef<HTMLCanvasElement | null>(null);
  const game = useRef<Game | null>(null);
  const keys = useRef(new Set<string>());
  const pointer = useRef<{ x: number; y: number } | null>(null); // canvas CSS pixels while held
  const view = useRef({ scale: 1, camX: 0, camY: 0, w: 0, h: 0 });
  const images = useRef<Record<string, HTMLImageElement>>({});
  const parts = useRef<Particle[]>([]);
  const floats = useRef<Floater[]>([]);
  const tracks = useRef<{ x: number; y: number }[]>([]);
  const wasFull = useRef(false);
  const startedRef = useRef(false);

  const [save, setSave] = useState<Save | null>(null);
  const [hud, setHud] = useState<Hud | null>(null);
  const [toast, setToast] = useState("");
  const [started, setStarted] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);

  const persist = useCallback((s: Save) => {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(s)); } catch { /* storage blocked: play without saving */ }
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(""), 2600);
    return () => clearTimeout(id);
  }, [toast]);

  // Load progress and any pictures that have been added (once).
  const picList = pics.join(",");
  useEffect(() => {
    let raw: string | null = null;
    try { raw = localStorage.getItem(SAVE_KEY); } catch { /* ignore */ }
    const s = loadSave(raw);
    game.current = newGame(s);
    setSave(s);
    for (const name of picList ? picList.split(",") : []) {
      const img = new Image();
      img.src = `/game/${name}.webp`;
      images.current[name] = img;
    }
  }, [picList]);

  // Load the 3D farm once its canvas is on the page.
  const ready = !!(save && hud);
  useEffect(() => {
    const cv = canvas3d.current;
    if (!ready || !cv) return;
    let gone = false, made: FarmScene | null = null;
    const flat = () => { scene.current = null; cv.style.display = "none"; };
    const lost = (e: Event) => { e.preventDefault(); if (!gone) flat(); };
    cv.addEventListener("webglcontextlost", lost);
    import("@/lib/farm3d/scene")
      .then((m) => { if (!gone) { made = new m.FarmScene(cv, document.createElement("canvas")); scene.current = made; } })
      .catch((e) => { if (!gone) { console.warn("3D farm not available:", e); flat(); } });
    return () => { gone = true; cv.removeEventListener("webglcontextlost", lost); made?.dispose(); scene.current = "wait"; };
  }, [ready]);

  const begin = () => {
    if (startedRef.current) return;
    startedRef.current = true;
    setStarted(true);
  };

  // The game loop: move, cut, sell, draw.
  useEffect(() => {
    if (!save) return;
    let raf = 0;
    let last = performance.now();
    let hudAt = 0;
    const frame = (now: number) => {
      const g = game.current;
      const cv = canvas.current;
      if (!g) { raf = requestAnimationFrame(frame); return; }
      if (!cv) {
        // The canvas appears once the first status is shown.
        setHud({ basket: { ...g.basket }, cap: stat(g.save, "basket"), coins: g.save.coins, dayTime: g.dayTime, dayCoins: g.dayCoins, orders: g.orders, prices: g.prices, day: g.save.day });
        raf = requestAnimationFrame(frame);
        return;
      }
      // Catch up in small steps when frames are slow (busy phone, background tab), up to half a second.
      let left = Math.min(0.5, (now - last) / 1000);
      const real = left;
      last = now;
      let full = wasFull.current;
      while (left > 0 && startedRef.current) {
        const d = Math.min(0.04, left);
        left -= d;
        const before = { x: g.x, y: g.y };
        const e = step(g, direction(g), d);
        full = e.full;
        const farm = scene.current;
        if (farm && farm !== "wait") { if (e.cut.length) farm.cut(g, e.cut); if (e.sale) farm.sold(e.sale.coins); } else effects(g, e.cut, before);
        if (e.sale) {
          const s = e.sale;
          setSave(g.save);
          persist(g.save);
          floats.current.push({ x: MILL.x + MILL.w / 2, y: MILL.y + 20, text: `+${s.coins}`, life: 1.6 });
          if (!scene.current) for (let k = 0; k < 18; k++) spark(MILL.x + MILL.w / 2, MILL.y + MILL.h / 2, "#ffd75e", 140);
          setToast(s.orders.length ? t("game.orderDone", { n: s.orders.reduce((a, o) => a + o.reward, 0) }) : t("game.sold", { n: s.coins }));
        }
        if (e.dayOver) {
          setSave(g.save);
          persist(g.save);
          setSummary({ day: g.save.day, coins: g.dayCoins, goal: dayGoal(g.save.day), stars: starsFor(g.save.day, g.dayCoins), orders: g.dayOrders });
          break;
        }
      }
      if (full && !wasFull.current) setToast(t("game.basketFull"));
      wasFull.current = full;
      tick(real);
      if (now - hudAt > 100) {
        hudAt = now;
        setHud({ basket: { ...g.basket }, cap: stat(g.save, "basket"), coins: g.save.coins, dayTime: g.dayTime, dayCoins: g.dayCoins, orders: g.orders, prices: g.prices, day: g.save.day });
      }
      const farm = scene.current;
      if (farm === "wait") { /* the 3D farm is still loading */ }
      else if (farm) { farm.render(g, now / 1000, real, startedRef.current); labels(cv, g, farm); }
      else draw(cv, g, now / 1000);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [save === null]);

  /** Keyboard (arrows / WASD) wins; otherwise drive towards the held mouse or finger. */
  function direction(g: Game): { x: number; y: number } | null {
    const k = keys.current;
    const x = (k.has("ArrowRight") || k.has("d") ? 1 : 0) - (k.has("ArrowLeft") || k.has("a") ? 1 : 0);
    const y = (k.has("ArrowDown") || k.has("s") ? 1 : 0) - (k.has("ArrowUp") || k.has("w") ? 1 : 0);
    if (x || y) { const l = Math.hypot(x, y); return { x: x / l, y: y / l }; }
    const p = pointer.current;
    if (!p) return null;
    const v = view.current, farm = scene.current;
    const at = farm && farm !== "wait" ? farm.toGround(p.x, p.y) : { x: v.camX + p.x / v.scale, y: v.camY + p.y / v.scale };
    const wx = at.x, wy = at.y;
    const dx = wx - g.x, dy = wy - g.y, d = Math.hypot(dx, dy);
    if (d < 8) return null;
    const pull = Math.min(1, d / 60);
    return { x: (dx / d) * pull, y: (dy / d) * pull };
  }

  // ---- effects: chaff when cutting, dust and wheel tracks when driving ----
  function spark(x: number, y: number, color: string, speed: number) {
    const a = Math.random() * Math.PI * 2, v = speed * (0.4 + Math.random() * 0.6);
    parts.current.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, life: 0.9, max: 0.9, size: 2 + Math.random() * 2.5, color });
  }
  function effects(g: Game, cut: CropId[], before: { x: number; y: number }) {
    const c = cutterAt(g);
    for (const crop of cut.slice(0, 6)) {
      for (let k = 0; k < 2; k++) {
        const back = g.angle + Math.PI + (Math.random() - 0.5) * 1.4, v = 60 + Math.random() * 80;
        parts.current.push({ x: c.x, y: c.y, vx: Math.cos(back) * v, vy: Math.sin(back) * v, life: 0.7, max: 0.7, size: 2 + Math.random() * 2, color: CROP_TINT[crop] });
      }
    }
    if (g.moving) {
      if (Math.random() < 0.25) {
        const bx = g.x - Math.cos(g.angle) * 24, by = g.y - Math.sin(g.angle) * 24;
        parts.current.push({ x: bx, y: by, vx: (Math.random() - 0.5) * 20, vy: (Math.random() - 0.5) * 20, life: 0.8, max: 0.8, size: 5 + Math.random() * 4, color: "rgba(150,120,80,.35)" });
      }
      const tr = tracks.current, lastT = tr[tr.length - 1];
      if (!lastT || Math.hypot(lastT.x - before.x, lastT.y - before.y) > 10) {
        tr.push({ x: g.x, y: g.y });
        if (tr.length > 160) tr.shift();
      }
    }
    if (parts.current.length > 260) parts.current.splice(0, parts.current.length - 260);
  }
  function tick(dt: number) {
    for (const p of parts.current) { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.92; p.vy *= 0.92; p.life -= dt; }
    parts.current = parts.current.filter((p) => p.life > 0);
    for (const f of floats.current) { f.y -= 30 * dt; f.life -= dt; }
    floats.current = floats.current.filter((f) => f.life > 0);
  }

  /** Grass, dirt roads and field soil never change: draw them once. */
  function buildGround(): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = WORLD_W; c.height = WORLD_H;
    const x = c.getContext("2d")!;
    const grass = x.createLinearGradient(0, 0, 0, WORLD_H);
    grass.addColorStop(0, "#9cc964");
    grass.addColorStop(1, "#82b351");
    x.fillStyle = grass;
    x.fillRect(0, 0, WORLD_W, WORLD_H);
    for (let i = 0; i < 900; i++) {
      x.fillStyle = noise(i) > 0.5 ? "rgba(255,255,255,.07)" : "rgba(30,70,20,.07)";
      x.beginPath();
      x.ellipse(noise(i * 3.1) * WORLD_W, noise(i * 7.7) * WORLD_H, 6 + noise(i * 1.3) * 18, 3 + noise(i * 2.9) * 8, noise(i) * 3, 0, Math.PI * 2);
      x.fill();
    }
    // Dirt roads from the mill to every field.
    const mx = MILL.x + MILL.w / 2, my = MILL.y + MILL.h / 2;
    for (const [w, col] of [[34, "#c9a571"], [24, "#d8b886"]] as const) {
      x.strokeStyle = col; x.lineWidth = w; x.lineCap = "round"; x.lineJoin = "round";
      for (const f of FIELDS) {
        const fx = f.x + (f.cols * CELL) / 2, fy = f.y + (f.rows * CELL) / 2;
        x.beginPath(); x.moveTo(mx, my); x.lineTo(mx, (my + fy) / 2 + 40); x.lineTo(fx, (my + fy) / 2 + 40); x.lineTo(fx, fy); x.stroke();
      }
    }
    for (const f of FIELDS) {
      const w = f.cols * CELL, h = f.rows * CELL;
      x.fillStyle = "rgba(40,25,10,.25)";
      x.beginPath(); x.roundRect(f.x - 6, f.y - 2, w + 12, h + 12, 12); x.fill();
      x.fillStyle = "#7d4f30";
      x.beginPath(); x.roundRect(f.x - 8, f.y - 8, w + 16, h + 16, 12); x.fill();
      x.fillStyle = "#8f5c38";
      x.beginPath(); x.roundRect(f.x - 4, f.y - 4, w + 8, h + 8, 9); x.fill();
      x.strokeStyle = "rgba(60,35,15,.35)"; x.lineWidth = 2;
      for (let r = 0; r <= f.rows; r++) { x.beginPath(); x.moveTo(f.x, f.y + r * CELL); x.lineTo(f.x + w, f.y + r * CELL); x.stroke(); }
    }
    return c;
  }

  /** Names, prices, "+coins", the mill arrow and the mini map, drawn flat over the 3D farm. */
  function labels(cv: HTMLCanvasElement, g: Game, farm: FarmScene) {
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.45, W / 2, H / 2, Math.max(W, H) * 0.78);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(1, "rgba(30,24,8,.26)");
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
    const at = (x: number, y: number, up: number) => farm.toScreen(x, up, y);
    for (const f of FIELDS) {
      const w = f.cols * CELL, h = f.rows * CELL;
      if (g.save.owned.includes(f.id)) {
        const p = at(f.x + w / 2, f.y - 6, 40);
        pill(ctx, cropName(f.crop), p.x, p.y, 12, "rgba(46,60,20,.72)");
      } else {
        const p = at(f.x + w / 2, f.y + h + 14, 52);
        pill(ctx, t("game.fieldOf", { crop: cropName(f.crop) }), p.x, p.y - 24, 13, "rgba(46,32,16,.8)");
        pill(ctx, t("game.fieldPrice", { n: f.price }), p.x, p.y, 12, "#b4513a");
      }
    }
    const load = basketCount(g.basket), mill = at(MILL.x + MILL.w / 2, MILL.y + MILL.h, 0);
    if (load) pill(ctx, t("game.sellHere"), mill.x, mill.y + 14, 13, "#3d6b22");
    for (const f of floats.current) {
      const p = at(MILL.x + MILL.w / 2, MILL.y + MILL.h / 2, 60 + (1.6 - f.life) * 45);
      ctx.globalAlpha = Math.min(1, f.life);
      ctx.font = "900 30px system-ui, sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
      ctx.lineWidth = 6; ctx.strokeStyle = "#5a3a10"; ctx.strokeText(f.text, p.x, p.y);
      ctx.fillStyle = "#ffd75e"; ctx.fillText(f.text, p.x, p.y);
      ctx.globalAlpha = 1;
    }
    if (load >= stat(g.save, "basket")) millArrow(ctx, mill.x, mill.y - 40, W, H);
    const s = Math.min(150, W * 0.3) / WORLD_W, ox = W - WORLD_W * s - 10, oy = H - WORLD_H * s - 10;
    miniMap(ctx, g, ox, oy, s);
    // What the camera sees.
    ctx.save();
    ctx.beginPath(); ctx.rect(ox, oy, WORLD_W * s, WORLD_H * s); ctx.clip();
    ctx.strokeStyle = "rgba(0,0,0,.5)"; ctx.lineWidth = 1;
    ctx.beginPath();
    [[0, 0], [W, 0], [W, H], [0, H]].forEach(([px, py]) => { const q = farm.toGround(px, py); ctx.lineTo(ox + q.x * s, oy + q.y * s); });
    ctx.closePath(); ctx.stroke();
    ctx.restore();
    mapDot(ctx, ox + g.x * s, oy + g.y * s);
  }

  /** Points to the mill from the edge of the view when it is out of sight. */
  function millArrow(ctx: CanvasRenderingContext2D, mx: number, my: number, W: number, H: number) {
    if (mx >= 0 && mx <= W && my >= 0 && my <= H) return;
    const cx = W / 2, cy = H / 2, a = Math.atan2(my - cy, mx - cx);
    const ax = Math.min(W - 30, Math.max(30, cx + Math.cos(a) * (W / 2 - 30)));
    const ay = Math.min(H - 30, Math.max(30, cy + Math.sin(a) * (H / 2 - 30)));
    ctx.save(); ctx.translate(ax, ay); ctx.rotate(a);
    ctx.fillStyle = "#ffd75e"; ctx.strokeStyle = "#5a3a10"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(-10, -12); ctx.lineTo(-4, 0); ctx.lineTo(-10, 12); ctx.closePath();
    ctx.stroke(); ctx.fill(); ctx.restore();
  }
  function miniMap(ctx: CanvasRenderingContext2D, g: Game, ox: number, oy: number, s: number) {
    ctx.fillStyle = "rgba(255,255,255,.85)";
    ctx.beginPath(); ctx.roundRect(ox - 4, oy - 4, WORLD_W * s + 8, WORLD_H * s + 8, 8); ctx.fill();
    ctx.fillStyle = "#9cc964"; ctx.fillRect(ox, oy, WORLD_W * s, WORLD_H * s);
    for (const f of FIELDS) {
      ctx.fillStyle = g.save.owned.includes(f.id) ? CROP_TINT[f.crop] : "rgba(80,60,40,.45)";
      ctx.fillRect(ox + f.x * s, oy + f.y * s, f.cols * CELL * s, f.rows * CELL * s);
    }
    ctx.fillStyle = "#b4513a"; ctx.fillRect(ox + MILL.x * s, oy + MILL.y * s, MILL.w * s, MILL.h * s);
  }
  function mapDot(ctx: CanvasRenderingContext2D, x: number, y: number) {
    ctx.fillStyle = "#fff"; ctx.strokeStyle = "#d9542c"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }

  function draw(cv: HTMLCanvasElement, g: Game, clock: number) {
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const cssW = cv.clientWidth, cssH = cv.clientHeight;
    if (cv.width !== Math.round(cssW * dpr) || cv.height !== Math.round(cssH * dpr)) {
      cv.width = Math.round(cssW * dpr);
      cv.height = Math.round(cssH * dpr);
    }
    // Zoom so the farm always fills the view (no empty bands on tall phone screens).
    const scale = Math.max(0.5, Math.min(1, cssW / 760), cssH / WORLD_H, cssW / WORLD_W);
    const viewW = cssW / scale, viewH = cssH / scale;
    const camX = Math.min(WORLD_W - viewW, Math.max(0, g.x - viewW / 2));
    const camY = Math.min(WORLD_H - viewH, Math.max(0, g.y - viewH / 2));
    view.current = { scale, camX, camY, w: viewW, h: viewH };
    const img = images.current;
    const ready = (n: string) => img[n]?.complete && img[n].naturalWidth > 0;
    if (!ground.current) ground.current = buildGround();

    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, -camX * dpr * scale, -camY * dpr * scale);
    ctx.drawImage(ground.current, 0, 0);

    // Wheel tracks.
    ctx.fillStyle = "rgba(90,60,30,.12)";
    for (const p of tracks.current) { ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, Math.PI * 2); ctx.fill(); }

    // Crops: ripe ones sway a little; cut ones grow back from a green sprout.
    for (const p of g.patches) {
      const f = p.field;
      const w = f.cols * CELL, h = f.rows * CELL;
      const owned = g.save.owned.includes(f.id);
      if (f.x + w < camX || f.x > camX + viewW || f.y + h < camY || f.y > camY + viewH) continue;
      for (let i = 0; i < p.grownAt.length; i++) {
        const gx = f.x + (i % f.cols) * CELL, gy = f.y + Math.floor(i / f.cols) * CELL;
        const r = regrowth(p, i, g.time);
        if (r >= 1) {
          const sway = Math.sin(clock * 2 + gx * 0.05 + gy * 0.03) * 1.6;
          if (ready(f.crop)) { ctx.drawImage(img[f.crop], gx + sway, gy, CELL, CELL); continue; }
          ctx.fillStyle = CROP_DARK[f.crop];
          ctx.beginPath(); ctx.roundRect(gx + 2, gy + 4, CELL - 4, CELL - 4, 6); ctx.fill();
          ctx.fillStyle = CROP_TINT[f.crop];
          ctx.beginPath(); ctx.roundRect(gx + 2 + sway, gy + 1, CELL - 4, CELL - 5, 6); ctx.fill();
          ctx.fillStyle = "rgba(255,255,255,.28)";
          ctx.beginPath(); ctx.ellipse(gx + 9 + sway, gy + 7, 5, 2.5, -0.4, 0, Math.PI * 2); ctx.fill();
        } else if (r > 0.15) {
          const s = 3 + (CELL / 2 - 4) * r;
          ctx.fillStyle = r > 0.7 ? mix(r, CROP_TINT[f.crop]) : "#6fa83c";
          ctx.beginPath(); ctx.arc(gx + CELL / 2, gy + CELL / 2, s / 2, 0, Math.PI * 2); ctx.fill();
        }
      }
      if (!owned) {
        ctx.fillStyle = "rgba(40,32,20,.55)";
        ctx.beginPath(); ctx.roundRect(f.x - 8, f.y - 8, w + 16, h + 16, 12); ctx.fill();
        pill(ctx, t("game.fieldOf", { crop: cropName(f.crop) }), f.x + w / 2, f.y + h / 2 - 14, 15, "rgba(0,0,0,.45)");
        pill(ctx, t("game.fieldPrice", { n: f.price }), f.x + w / 2, f.y + h / 2 + 16, 13, "#b4513a");
      } else {
        pill(ctx, cropName(f.crop), f.x + w / 2, f.y - 20, 12, "rgba(0,0,0,.35)");
      }
    }

    // The mill: a glowing yard when you have millet to sell.
    const hasLoad = basketCount(g.basket) > 0;
    if (hasLoad) {
      const pulse = 0.35 + 0.25 * Math.sin(clock * 4);
      ctx.fillStyle = `rgba(255,215,94,${pulse})`;
      ctx.beginPath(); ctx.roundRect(MILL.x - 12, MILL.y - 12, MILL.w + 24, MILL.h + 24, 26); ctx.fill();
    }
    if (ready("mill")) ctx.drawImage(img.mill, MILL.x, MILL.y, MILL.w, MILL.h);
    else {
      ctx.fillStyle = "rgba(40,25,10,.25)";
      ctx.beginPath(); ctx.roundRect(MILL.x + 4, MILL.y + 8, MILL.w, MILL.h, 18); ctx.fill();
      ctx.fillStyle = "#efe0bf";
      ctx.beginPath(); ctx.roundRect(MILL.x, MILL.y, MILL.w, MILL.h, 18); ctx.fill();
      ctx.strokeStyle = "#b4513a"; ctx.lineWidth = 4; ctx.setLineDash([10, 8]);
      ctx.beginPath(); ctx.roundRect(MILL.x + 7, MILL.y + 7, MILL.w - 14, MILL.h - 14, 12); ctx.stroke();
      ctx.setLineDash([]);
      pill(ctx, t("game.mill"), MILL.x + MILL.w / 2, MILL.y + MILL.h / 2, 18, "#b4513a");
    }
    if (hasLoad) pill(ctx, t("game.sellHere"), MILL.x + MILL.w / 2, MILL.y + MILL.h + 22, 12, "#3d6b22");

    // Dust and chaff.
    for (const p of parts.current) {
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // The harvester.
    const cap = stat(g.save, "basket");
    if (g.moving) {
      const c = cutterAt(g);
      ctx.strokeStyle = "rgba(255,241,168,.55)"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(c.x, c.y, stat(g.save, "cutter"), 0, Math.PI * 2); ctx.stroke();
    }
    ctx.save();
    ctx.translate(g.x, g.y);
    ctx.rotate(g.angle);
    if (ready("harvester")) ctx.drawImage(img.harvester, -26, -20, 52, 40);
    else drawHarvester(ctx, basketCount(g.basket) / cap, g.moving ? clock : 0);
    ctx.restore();

    // Floating "+coins".
    for (const f of floats.current) {
      ctx.globalAlpha = Math.min(1, f.life);
      ctx.font = "900 22px system-ui, sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.lineWidth = 5; ctx.strokeStyle = "#5a3a10"; ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = "#ffd75e"; ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;

    // Screen-space extras.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Soft vignette.
    const vg = ctx.createRadialGradient(cssW / 2, cssH / 2, Math.min(cssW, cssH) * 0.35, cssW / 2, cssH / 2, Math.max(cssW, cssH) * 0.75);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(1, "rgba(20,30,10,.28)");
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, cssW, cssH);
    // Arrow to the mill when the basket is full and the mill is off screen.
    const mx = (MILL.x + MILL.w / 2 - camX) * scale, my = (MILL.y + MILL.h / 2 - camY) * scale;
    if (basketCount(g.basket) >= cap) millArrow(ctx, mx, my, cssW, cssH);
    // Mini map.
    const mmS = Math.min(150, cssW * 0.3) / WORLD_W, ox = cssW - WORLD_W * mmS - 10, oy = cssH - WORLD_H * mmS - 10;
    miniMap(ctx, g, ox, oy, mmS);
    ctx.strokeStyle = "rgba(0,0,0,.5)"; ctx.lineWidth = 1;
    ctx.strokeRect(ox + camX * mmS, oy + camY * mmS, Math.min(WORLD_W, viewW) * mmS, Math.min(WORLD_H, viewH) * mmS);
    mapDot(ctx, ox + g.x * mmS, oy + g.y * mmS);
  }

  /** A simple stand-in harvester (until harvester.webp is added): body, wheels, spinning reel, basket fill. */
  function drawHarvester(ctx: CanvasRenderingContext2D, fill: number, clock: number) {
    ctx.fillStyle = "rgba(0,0,0,.22)";
    ctx.beginPath(); ctx.roundRect(-22, -14, 46, 34, 9); ctx.fill();
    ctx.fillStyle = "#2b2b2b";
    for (const [wx, wy] of [[-18, -19], [-18, 13], [6, -19], [6, 13]]) { ctx.beginPath(); ctx.roundRect(wx, wy, 12, 6, 2); ctx.fill(); }
    const body = ctx.createLinearGradient(0, -16, 0, 16);
    body.addColorStop(0, "#ef7a45"); body.addColorStop(1, "#c4431f");
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.roundRect(-24, -16, 40, 32, 9); ctx.fill();
    ctx.fillStyle = "#e9b23a";
    ctx.beginPath(); ctx.roundRect(15, -21, 9, 42, 4); ctx.fill();
    ctx.strokeStyle = "rgba(90,60,10,.6)"; ctx.lineWidth = 2;
    for (let k = 0; k < 4; k++) {
      const yy = -19 + ((k * 10 + clock * 60) % 40);
      ctx.beginPath(); ctx.moveTo(16, yy); ctx.lineTo(23, yy); ctx.stroke();
    }
    ctx.fillStyle = "#5a2a17";
    ctx.beginPath(); ctx.roundRect(-20, -11, 24, 22, 5); ctx.fill();
    const f = 20 * Math.min(1, fill);
    ctx.fillStyle = fill >= 1 ? "#ffcf3f" : "#ffe08a";
    ctx.beginPath(); ctx.roundRect(-18, 9 - f, 20, f, 3); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.35)";
    ctx.beginPath(); ctx.roundRect(6, -12, 7, 24, 3); ctx.fill();
  }

  function pill(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, bg: string) {
    ctx.font = `800 ${size}px system-ui, sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const w = ctx.measureText(text).width + size * 1.2, h = size * 1.7;
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2); ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.fillText(text, x, y + 1);
  }

  // ---- controls ----
  function onKey(e: React.KeyboardEvent, down: boolean) {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "w", "a", "s", "d"].includes(k)) return;
    e.preventDefault();
    if (down) { keys.current.add(k); begin(); } else keys.current.delete(k);
  }
  function pointAt(e: React.PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    pointer.current = { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  // ---- shop and days ----
  function apply(r: { ok: true; save: Save } | { ok: false; reason: string }, field = false) {
    const g = game.current;
    if (!g) return;
    if (!r.ok) { if (r.reason === "coins") setToast(t("game.needCoins")); return; }
    g.save = r.save;
    if (field) refreshOrders(g);
    setSave(r.save);
    persist(r.save);
    setToast(t("game.bought"));
  }
  function nextDay() {
    const g = game.current;
    if (!g) return;
    startDay(g);
    setSave(g.save);
    persist(g.save);
    setSummary(null);
    wrap.current?.focus({ preventScroll: true });
  }
  function reset() {
    if (!window.confirm(t("game.resetConfirm"))) return;
    const s = newSave();
    game.current = newGame(s);
    tracks.current = [];
    if (scene.current && scene.current !== "wait") scene.current.clearTracks();
    setSummary(null);
    setSave(s);
    persist(s);
  }

  if (!save || !hud) {
    return <div className="grid min-h-[420px] place-items-center rounded-[22px] bg-leaf-50 text-ink-soft" aria-busy="true">…</div>;
  }

  const title = titleOf(save.earned);
  const nextTitle = title < TITLE_AT.length ? TITLE_AT[title] : null;
  const toNext = nextTitle === null ? 1 : (save.earned - TITLE_AT[title - 1]) / (nextTitle - TITLE_AT[title - 1]);
  const load = basketCount(hud.basket);
  const full = load >= hud.cap;
  const goal = dayGoal(hud.day);
  const timeLeft = Math.max(0, Math.ceil(DAY_SECONDS - hud.dayTime));
  const crops = ownedCrops(save);
  // Orders take millet from the basket in turn, the same way the mill pays them.
  const spare = { ...hud.basket };
  const orderHave = hud.orders.map((o) => {
    const have = Math.min(o.need, spare[o.crop]);
    if (have >= o.need) spare[o.crop] -= o.need;
    return have;
  });

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
      <section className="grid gap-3 rounded-[22px] bg-white p-2 shadow-[0_18px_40px_-28px_rgba(40,32,20,.45)] ring-1 ring-[#ece6da] sm:p-4">
        <div className="grid grid-cols-3 gap-2">
          <div className="grid content-center rounded-2xl bg-grain-50 px-3 py-2 text-grain-700">
            <span className="text-[11px] font-bold uppercase tracking-wide opacity-80">{t("game.coins")}</span>
            <span className="font-display text-2xl font-bold tabular-nums leading-tight">{hud.coins}</span>
          </div>
          <div className={`grid content-center gap-1 rounded-2xl px-3 py-2 ${full ? "bg-[#fde8e4] text-[#a3341f]" : "bg-leaf-50 text-leaf-800"}`}>
            <span className="text-[11px] font-bold uppercase tracking-wide opacity-80">{t("game.basket")}</span>
            <span className="font-display text-xl font-bold tabular-nums leading-tight">{load}/{hud.cap}</span>
            <span className="flex h-1.5 overflow-hidden rounded-full bg-white" aria-hidden>
              {CROP_IDS.map((c) => <span key={c} className="block h-full" style={{ width: `${(hud.basket[c] / hud.cap) * 100}%`, background: CROP_TINT[c] }} />)}
            </span>
          </div>
          <div className="grid content-center gap-1 rounded-2xl bg-[#f4efe6] px-3 py-2">
            <span className="text-[11px] font-bold uppercase tracking-wide text-ink-soft">{t("game.titleLabel")}</span>
            <span className="line-clamp-2 text-sm font-bold leading-tight text-ink">{t(`game.titles.${TITLES[title - 1]}` as TKey)}</span>
            <span className="h-1.5 overflow-hidden rounded-full bg-white" aria-hidden>
              <span className="block h-full rounded-full bg-gradient-to-r from-grain-300 to-grain-600" style={{ width: `${Math.round(toNext * 100)}%` }} />
            </span>
          </div>
        </div>

        <div
          ref={wrap}
          tabIndex={0}
          role="application"
          aria-label={t("game.canvasLabel")}
          onKeyDown={(e) => onKey(e, true)}
          onKeyUp={(e) => onKey(e, false)}
          onBlur={() => keys.current.clear()}
          className="relative overflow-hidden rounded-2xl outline-none ring-leaf-600 focus-visible:ring-4"
        >
          <canvas ref={canvas3d} aria-hidden className="absolute inset-0 h-full w-full bg-[#8fbd5c]" />
          <canvas
            ref={canvas}
            className="relative block h-[min(68vh,620px)] min-h-[400px] w-full touch-none select-none"
            onPointerDown={(e) => { try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* not a live pointer */ } wrap.current?.focus({ preventScroll: true }); begin(); pointAt(e); }}
            onPointerMove={(e) => { if (pointer.current) pointAt(e); }}
            onPointerUp={() => { pointer.current = null; }}
            onPointerCancel={() => { pointer.current = null; }}
            onContextMenu={(e) => e.preventDefault()}
          />

          {/* Day clock and goal */}
          <div className="pointer-events-none absolute left-2 right-2 top-2 flex flex-wrap items-start gap-2 sm:left-3 sm:right-3 sm:top-3">
            <div className="grid min-w-[150px] gap-1 rounded-2xl bg-white/90 px-3 py-2 shadow-md backdrop-blur-sm">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-xs font-extrabold uppercase tracking-wide text-leaf-800">{t("game.day", { n: hud.day })}</span>
                <span className={`font-display text-sm font-bold tabular-nums ${timeLeft <= 20 ? "text-[#c4431f]" : "text-ink"}`}>{fmtTime(timeLeft)}</span>
              </div>
              <span className="h-1.5 overflow-hidden rounded-full bg-[#ece6da]">
                <span className="block h-full rounded-full bg-leaf-600" style={{ width: `${Math.min(100, (hud.dayTime / DAY_SECONDS) * 100)}%` }} />
              </span>
              <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-ink-soft">
                <span>{t("game.goal", { have: hud.dayCoins, n: goal })}</span>
                <Stars n={starsFor(hud.day, hud.dayCoins)} small />
              </div>
            </div>

            {/* Mill orders */}
            <ul className="grid gap-1.5" aria-label={t("game.ordersTitle")}>
              {hud.orders.map((o, idx) => {
                const have = orderHave[idx];
                const ok = have >= o.need;
                return (
                  <li key={o.id} className={`flex items-center gap-2 rounded-2xl px-2.5 py-1.5 text-xs font-bold shadow-md backdrop-blur-sm ${ok ? "bg-leaf-700/95 text-white" : "bg-white/90 text-ink"}`}>
                    <span className="h-3.5 w-3.5 shrink-0 rounded" style={{ background: CROP_TINT[o.crop] }} aria-hidden />
                    <span>{t("game.orderText", { have, n: o.need, crop: cropName(o.crop) })}</span>
                    <span className={ok ? "text-grain-300" : "text-grain-700"}>+{o.reward}</span>
                  </li>
                );
              })}
            </ul>
          </div>

          {toast && (
            <p className="pointer-events-none absolute inset-x-0 bottom-4 mx-auto w-fit max-w-[80%] rounded-full bg-leaf-900/85 px-4 py-2 text-center text-sm font-bold text-white shadow-lg" role="status" aria-live="polite">
              {toast}
            </p>
          )}

          {!started && !summary && (
            <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black/15 p-4">
              <div className="grid max-w-sm gap-2 rounded-3xl bg-white/95 px-6 py-5 text-center shadow-xl">
                <p className="font-display text-xl font-bold text-leaf-800">{t("game.day", { n: hud.day })}</p>
                <p className="text-sm font-semibold text-ink">{t("game.goalIntro", { n: goal, s: DAY_SECONDS })}</p>
                <p className="text-xs text-ink-soft">{t("game.tapToStart")}</p>
              </div>
            </div>
          )}

          {summary && (
            <div className="absolute inset-0 grid place-items-center bg-black/40 p-4">
              <div className="grid w-full max-w-sm gap-3 rounded-3xl bg-white px-6 py-6 text-center shadow-2xl">
                <p className="font-display text-2xl font-bold text-leaf-800">{t("game.dayDone", { n: summary.day })}</p>
                <Stars n={summary.stars} />
                <p className="text-sm font-semibold text-ink">
                  {summary.stars ? t("game.passed") : t("game.missed")}
                </p>
                <dl className="mx-auto grid w-full gap-1 text-sm">
                  <Row label={t("game.earnedToday")} value={`${summary.coins} / ${summary.goal}`} />
                  <Row label={t("game.ordersDone")} value={String(summary.orders)} />
                  <Row label={t("game.starsAt")} value={`${summary.goal} · ${Math.ceil(summary.goal * 1.5)} · ${summary.goal * 2}`} />
                </dl>
                <p className="text-xs text-ink-soft">{t("game.shopHint")}</p>
                <button type="button" onClick={nextDay} className="btn-primary rounded-full px-6">
                  {summary.stars ? t("game.nextDay", { n: summary.day + 1 }) : t("game.retry", { n: summary.day })}
                </button>
              </div>
            </div>
          )}
        </div>
        <p className="px-1 text-xs text-ink-soft">{t("game.how1")}</p>
      </section>

      <aside className="grid gap-4">
        <section className="rounded-[22px] bg-white p-4 ring-1 ring-[#ece6da]">
          <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-grain-700">{t("game.pricesTitle")}</h2>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-2">
            {crops.map((c) => {
              const m = hud.prices[c];
              return (
                <li key={c} className="flex items-center gap-2 rounded-xl bg-[#f7f3ec] px-2.5 py-2">
                  <span className="h-4 w-4 shrink-0 rounded" style={{ background: CROP_TINT[c] }} aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-xs font-bold text-ink">{cropName(c)}</span>
                  <span className={`text-xs font-extrabold tabular-nums ${m > 1 ? "text-leaf-700" : m < 1 ? "text-[#c4431f]" : "text-ink-soft"}`}>
                    {priceOf(hud.prices, c)}{m !== 1 && <span className="ml-1 text-[10px]">{m > 1 ? "▲" : "▼"}{Math.round(Math.abs(m - 1) * 100)}%</span>}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-xs text-ink-soft">{t("game.pricesHelp")}</p>
        </section>

        <section className="rounded-[22px] bg-white p-4 ring-1 ring-[#ece6da]">
          <h2 className="mb-3 font-display text-lg font-bold text-ink">{t("game.shopTitle")}</h2>
          <ul className="grid gap-2">
            {UPS.map((k) => {
              const price = nextPrice(save, k);
              const max = UPGRADES[k].values.length;
              return (
                <li key={k} className="flex items-center gap-3 rounded-2xl bg-[#f7f3ec] p-3">
                  <span className="grid min-w-0 flex-1 gap-1">
                    <span className="text-sm font-bold text-ink">{t(`game.upgrades.${k}.name` as TKey)}</span>
                    <span className="text-xs text-ink-soft">{t(`game.upgrades.${k}.desc` as TKey, { n: stat(save, k) })}</span>
                    <span className="flex gap-1" aria-label={t("game.level", { n: save.up[k] + 1, max })}>
                      {Array.from({ length: max }, (_, i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i <= save.up[k] ? "bg-leaf-600" : "bg-[#e6dccb]"}`} />)}
                    </span>
                  </span>
                  {price === null ? (
                    <span className="rounded-full bg-leaf-50 px-3 py-1.5 text-xs font-bold text-leaf-800">{t("game.maxed")}</span>
                  ) : (
                    <button type="button" onClick={() => apply(buyUpgrade(save, k))} disabled={save.coins < price} className="btn-primary shrink-0 rounded-full px-3 py-1.5 text-xs disabled:opacity-45">
                      {t("game.buy", { n: price })}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>

          <h3 className="mb-2 mt-4 text-sm font-bold uppercase tracking-wide text-grain-700">{t("game.fieldsTitle")}</h3>
          <ul className="grid gap-2">
            {FIELDS.filter((f) => f.price > 0).map((f) => {
              const owned = save.owned.includes(f.id);
              return (
                <li key={f.id} className="flex items-center gap-3 rounded-2xl bg-[#f7f3ec] p-3">
                  <span className="h-8 w-8 shrink-0 rounded-lg shadow-inner" style={{ background: CROP_TINT[f.crop] }} aria-hidden />
                  <span className="grid min-w-0 flex-1">
                    <span className="text-sm font-bold text-ink">{t("game.fieldOf", { crop: cropName(f.crop) })}</span>
                    <span className="text-xs text-ink-soft">{t("game.fieldInfo", { n: CROPS[f.crop].value, s: CROPS[f.crop].regrow })}</span>
                  </span>
                  {owned ? (
                    <span className="rounded-full bg-leaf-50 px-3 py-1.5 text-xs font-bold text-leaf-800">{t("game.owned")}</span>
                  ) : (
                    <button type="button" onClick={() => apply(buyField(save, f.id), true)} disabled={save.coins < f.price} className="btn-primary shrink-0 rounded-full px-3 py-1.5 text-xs disabled:opacity-45">
                      {t("game.buy", { n: f.price })}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        <section className="rounded-[22px] bg-gradient-to-br from-grain-50 to-white p-4 ring-1 ring-[#ece6da]">
          <h2 className="mb-1 text-sm font-bold uppercase tracking-wide text-grain-700">{t("game.factTitle")}</h2>
          <p className="text-sm text-ink">{t(`game.facts.f${(save.sales % FACTS) + 1}` as TKey)}</p>
        </section>

        <details className="rounded-[22px] bg-white p-4 ring-1 ring-[#ece6da]">
          <summary className="cursor-pointer font-display text-base font-bold text-ink">{t("game.howTitle")}</summary>
          <ol className="mt-2 grid list-decimal gap-1 pl-5 text-sm text-ink-soft">
            <li>{t("game.how1")}</li>
            <li>{t("game.how2")}</li>
            <li>{t("game.how3")}</li>
            <li>{t("game.how5", { s: DAY_SECONDS })}</li>
            <li>{t("game.how4")}</li>
          </ol>
        </details>

        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-ink-soft">
          <span>{t("game.saved")}</span>
          <button type="button" onClick={reset} className="font-bold text-[#a3341f] hover:underline">{t("game.reset")}</button>
        </div>
        <Link href="/c/all" className="btn-ghost rounded-full px-4 text-center">{t("game.shopLink")}</Link>
      </aside>
    </div>
  );
}

function Stars({ n, small = false }: { n: number; small?: boolean }) {
  return (
    <span className={`inline-flex justify-center gap-0.5 ${small ? "text-sm" : "text-3xl"}`} aria-label={`${n}/3`}>
      {[1, 2, 3].map((k) => <span key={k} className={k <= n ? "text-grain-500" : "text-[#e6dccb]"} aria-hidden>★</span>)}
    </span>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-dashed border-[#e6dccb] py-1">
      <dt className="text-left text-ink-soft">{label}</dt>
      <dd className="font-bold tabular-nums text-ink">{value}</dd>
    </div>
  );
}

const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** Young millet is green and turns to the crop's colour as it grows back. */
function mix(g: number, ripe: string): string {
  const a = [0x6f, 0xa8, 0x3c];
  const b = [1, 3, 5].map((k) => parseInt(ripe.slice(k, k + 2), 16));
  return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * g)).join(",")})`;
}
