"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

/**
 * Guided tour of the admin panel. It highlights parts of the dashboard and menu one at a
 * time with a short explanation. Starts automatically on a staff member's first visit to
 * the dashboard, and any time from the "Take a tour" button (/admin?tour=1).
 * Steps whose target isn't on screen (for example, menu items a role can't use) are skipped.
 */

type Step = { target?: string; title: string; body: string };

const STEPS: Step[] = [
  { title: "Welcome to your admin panel 👋", body: "This quick tour shows where everything lives. It takes about a minute. Use Next and Back, or your arrow keys. Press Esc to stop at any time." },
  { target: "dash-sales", title: "Sales at a glance", body: "Today's sales, this month's sales and the average order value. Unpaid and unconfirmed cash-on-delivery orders aren't counted until they're confirmed." },
  { target: "dash-queue", title: "Your order queue", body: "Orders waiting for you, by stage. Cards with a yellow edge need action: confirm COD orders by phone or WhatsApp, then pick, pack and ship. Click a card to open that list." },
  { target: "dash-b2b", title: "Business customers", body: "New business applications to approve, quotes to price, overdue credit and new distributor enquiries." },
  { target: "dash-stock", title: "Stock alerts", body: "Products running low and batches close to their expiry date, so you can restock or run an offer before stock expires." },
  { target: "nav:/admin/reports", title: "Reports", body: "Sales charts, top products and customers for any date range, plus downloads: orders, GST summary, GSTR-1 files for your accountant, and stock valuation." },
  { target: "nav:/admin/orders", title: "Orders", body: "Every retail and bulk order. Open one to update its status, book the courier, print the GST invoice, record bank payments or add the e-way bill." },
  { target: "nav:/admin/products", title: "Products", body: "Add or edit products, pack sizes and prices, nutrition tables, photos, GST rates, and business prices per tier." },
  { target: "nav:/admin/inventory", title: "Inventory & batches", body: "Receive new stock by batch with manufacture and expiry dates. Orders always ship the batch that expires first. Use batch lookup for recalls." },
  { target: "nav:/admin/coupons", title: "Coupons", body: "Create discount codes like WELCOME10, set minimum order values, limits and end dates, and switch codes on or off." },
  { target: "nav:/admin/b2b", title: "Business (B2B)", body: "Approve distributors and retailers, set their price tier and credit limit, price quote requests and follow up on enquiries." },
  { target: "nav:/admin/customers", title: "Customers", body: "Everyone who has shopped, with order count, lifetime value and Club points. You can add or remove points with a reason." },
  { target: "nav:/admin/subscriptions", title: "Subscriptions", body: "Subscribe & save customers, their next delivery date and estimated monthly revenue. Use “Run due renewals now” if you need to process renewals by hand." },
  { target: "nav:/admin/carts", title: "Abandoned carts", body: "Carts left without ordering, the WhatsApp reminders sent, and how many came back to buy." },
  { target: "nav:/admin/reviews", title: "Reviews", body: "Approve or remove customer reviews and photos before they appear on the store. Approving a photo review gives the customer bonus points." },
  { target: "nav:/admin/settings", title: "Settings", body: "Shipping fees, COD rules, business discounts, points, referrals and reminder timings. Changes apply straight away." },
  { target: "nav:/admin/users", title: "Staff & roles", body: "Give each team member their own login and choose their role: Admin, Manager, Sales, Warehouse or Support. Reset forgotten passwords and switch off access when someone leaves." },
  { target: "nav:/admin/account", title: "My account", body: "Change your own name and password here." },
  { target: "tour-button", title: "Need a refresher?", body: "Click “Take a tour” any time to see this walkthrough again." },
  { title: "You're all set 🎉", body: "That's the tour. Start with the order queue on the dashboard; it shows what needs doing next." },
];

const DONE_KEY = "nfz_admin_tour_done_v1";
const PAD = 8;

export function AdminTour() {
  const path = usePathname();
  const router = useRouter();
  const params = useSearchParams();
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [vw, setVw] = useState({ w: 0, h: 0 });
  const boxRef = useRef<HTMLDivElement>(null);

  // Only steps whose highlighted element exists for this staff member.
  const steps = useMemo(
    () => (open ? STEPS.filter((s) => !s.target || document.querySelector(`[data-tour="${s.target}"]`)) : STEPS),
    [open],
  );
  const step = steps[i];

  const finish = useCallback(() => {
    setOpen(false);
    try { localStorage.setItem(DONE_KEY, "1"); } catch {}
    if (params.get("tour")) router.replace("/admin");
  }, [params, router]);

  // Open every sidebar group while the tour runs (closed drop-downs would hide its menu targets).
  useEffect(() => {
    document.dispatchEvent(new CustomEvent("admin-nav-show-all", { detail: open }));
  }, [open]);

  // Start: ?tour=1, or first visit to the dashboard on this browser.
  useEffect(() => {
    if (path !== "/admin") return;
    let seen = false;
    try { seen = localStorage.getItem(DONE_KEY) === "1"; } catch {}
    if (params.get("tour") === "1" || !seen) {
      setI(0);
      setOpen(true);
    }
  }, [path, params]);

  // Find, scroll to and measure the highlighted element; keep it measured on scroll/resize.
  useLayoutEffect(() => {
    if (!open || !step) return;
    const el = step.target ? (document.querySelector(`[data-tour="${step.target}"]`) as HTMLElement | null) : null;
    // Instant scroll: smooth scrolling gets cut short when steps change quickly.
    if (el) el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" as ScrollBehavior });
    let raf = 0;
    const measure = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        setVw({ w: window.innerWidth, h: window.innerHeight });
        setRect(el ? el.getBoundingClientRect() : null);
      });
    };
    measure();
    const t = setTimeout(measure, 120); // after layout settles
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      clearTimeout(t);
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [open, step]);

  useEffect(() => {
    if (!open) return;
    boxRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
      if (e.key === "ArrowRight") setI((n) => Math.min(n + 1, steps.length - 1));
      if (e.key === "ArrowLeft") setI((n) => Math.max(n - 1, 0));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, steps.length, finish, i]);

  if (!open || !step) return null;

  // Place the card beside the highlighted element: right, then below, then above; centred if no target.
  const W = Math.min(340, vw.w - 32);
  let style: React.CSSProperties = { width: W, left: (vw.w - W) / 2, top: Math.max(16, vw.h / 2 - 120) };
  if (rect) {
    const spaceRight = vw.w - rect.right;
    if (spaceRight > W + 32) style = { width: W, left: rect.right + PAD + 12, top: Math.min(Math.max(16, rect.top - 8), vw.h - 260) };
    else if (vw.h - rect.bottom > 230) style = { width: W, left: Math.min(Math.max(16, rect.left), vw.w - W - 16), top: rect.bottom + PAD + 12 };
    else style = { width: W, left: Math.min(Math.max(16, rect.left), vw.w - W - 16), bottom: vw.h - rect.top + PAD + 12 };
  }
  const last = i === steps.length - 1;

  return (
    <div className="fixed inset-0 z-[100]" aria-live="polite">
      {/* Dim the page, with a spotlight cut out around the current element */}
      {rect ? (
        <div
          className="pointer-events-none fixed rounded-xl ring-4 ring-grain-300 transition-[left,top,width,height] duration-200"
          style={{
            left: rect.left - PAD, top: rect.top - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2,
            boxShadow: "0 0 0 9999px rgba(15, 23, 12, .62)",
          }}
        />
      ) : (
        <div className="fixed inset-0 bg-[rgba(15,23,12,.62)]" />
      )}
      <div className="fixed inset-0" onClick={finish} aria-hidden />
      <div
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        tabIndex={-1}
        className="fixed grid gap-3 rounded-2xl bg-white p-5 text-ink shadow-2xl outline-none transition-[left,top,bottom] duration-200"
        style={style}
      >
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-semibold uppercase tracking-wide text-leaf-600">Step {i + 1} of {steps.length}</span>
          <button onClick={finish} className="text-sm text-ink-soft underline hover:text-ink">Skip tour</button>
        </div>
        <h2 id="tour-title" className="text-lg font-bold">{step.title}</h2>
        <p className="text-sm leading-relaxed text-ink-soft">{step.body}</p>
        <div className="h-1.5 overflow-hidden rounded-full bg-leaf-50" aria-hidden>
          <div className="h-full rounded-full bg-leaf-600 transition-all" style={{ width: `${((i + 1) / steps.length) * 100}%` }} />
        </div>
        <div className="flex items-center justify-between gap-2">
          <button onClick={() => setI((n) => Math.max(0, n - 1))} disabled={i === 0} className="btn-ghost py-2 disabled:invisible">Back</button>
          <button onClick={() => (last ? finish() : setI((n) => n + 1))} className="btn-primary py-2">{last ? "Finish" : i === 0 ? "Start the tour" : "Next"}</button>
        </div>
      </div>
    </div>
  );
}
