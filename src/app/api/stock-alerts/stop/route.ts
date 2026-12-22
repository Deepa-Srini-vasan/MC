import { db } from "@/lib/core/db";
import { checkStopToken, unsubscribeStockAlert } from "@/lib/catalog/backInStock";

/**
 * Link in back-in-stock WhatsApp messages. The link carries an alert id and a signature, never the
 * phone number. GET only shows a confirm button (link previews must not cancel anything); POST cancels
 * every alert still waiting for that number.
 */

export const dynamic = "force-dynamic";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function page(title: string, body: string, status = 200) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(title)} · Nutri Foodzee</title>
<style>
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#fbf7ee;color:#2b2350;display:grid;place-items:center;min-height:100vh;padding:16px;box-sizing:border-box}
main{max-width:420px;width:100%;background:#fff;border:2px solid #ece6d8;border-radius:28px;padding:28px;box-shadow:0 10px 24px -18px rgba(43,35,80,.45)}
h1{font-size:1.4rem;margin:0 0 .5rem}p{line-height:1.5;color:#5b5475}
button,a.btn{display:inline-block;margin-top:12px;background:#2f6b3a;color:#fff;border:0;border-radius:999px;padding:12px 20px;font-weight:700;font-size:1rem;cursor:pointer;text-decoration:none}
button:focus-visible,a:focus-visible{outline:3px solid #e0a82e;outline-offset:2px}
</style></head><body><main>${body}</main></body></html>`;
  return new Response(html, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}

const invalid = () => page("Link not valid", `<h1>This link isn't valid</h1><p>It may have been copied incompletely. You can still cancel alerts from your account or the product page.</p><a class="btn" href="/">Go to Nutri Foodzee</a>`, 400);

export async function GET(req: Request) {
  const u = new URL(req.url);
  const a = u.searchParams.get("a") ?? "";
  const t = u.searchParams.get("t") ?? "";
  if (!a || !checkStopToken(a, t)) return invalid();
  return page(
    "Stop restock alerts",
    `<h1>Stop restock alerts?</h1><p>We'll cancel every back-in-stock alert still waiting for this number. You can ask again any time from a product page.</p>
<form method="post"><input type="hidden" name="a" value="${esc(a)}"><input type="hidden" name="t" value="${esc(t)}"><button>Yes, stop my alerts</button></form>`,
  );
}

export async function POST(req: Request) {
  const fd = await req.formData().catch(() => null);
  const a = String(fd?.get("a") ?? "");
  const t = String(fd?.get("t") ?? "");
  if (!a || !checkStopToken(a, t)) return invalid();
  const alert = await db.stockAlert.findUnique({ where: { id: a }, select: { phone: true } });
  const removed = alert ? await unsubscribeStockAlert(alert.phone) : 0;
  return page(
    "Alerts stopped",
    `<h1>Done</h1><p>${removed ? `We cancelled ${removed} waiting alert${removed === 1 ? "" : "s"}.` : "There were no alerts waiting for this number."} You won't get more restock messages unless you ask again.</p><a class="btn" href="/">Back to the shop</a>`,
  );
}
