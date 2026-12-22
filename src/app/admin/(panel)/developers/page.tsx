import { db } from "@/lib/core/db";
import { pageGuard } from "../guard";
import { siteUrl } from "@/lib/core/site";
import { API_LIMITS, API_SCOPES, WEBHOOK_EVENTS, isApiScope, parseList } from "@/lib/auth/apiRules";
import { createApiKey, createWebhook, deleteWebhook, revokeApiKey, testWebhook, toggleWebhook } from "../../developerActions";
import { DevForm } from "./DevForms";

export const metadata = { title: "Developers & API" };
export const dynamic = "force-dynamic";

const when = (d: Date | null) => (d ? d.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) : "Never");

const Code = ({ children }: { children: string }) => <pre className="overflow-x-auto rounded-lg bg-ink p-3 text-xs leading-relaxed text-white"><code>{children}</code></pre>;

/** API keys, webhooks and the API documentation. */
export default async function Developers() {
  await pageGuard("settings");
  const [keys, hooks] = await Promise.all([
    db.apiKey.findMany({ orderBy: [{ revokedAt: "asc" }, { createdAt: "desc" }] }),
    db.webhook.findMany({ orderBy: { createdAt: "asc" }, include: { deliveries: { orderBy: { createdAt: "desc" }, take: 5 } } }),
  ]);
  const base = `${siteUrl()}/api/v1`;

  return (
    <div className="grid max-w-5xl gap-6">
      <div>
        <h1 className="page-title">Developers & API</h1>
        <p className="max-w-3xl text-sm text-ink-soft">
          Let your own tools read the store (accounting, ERP, spreadsheets, Zapier or Make) and hear about orders as they happen.
          The API is read-only: nothing outside can change prices, stock or orders.
        </p>
      </div>

      {/* ---------- Keys ---------- */}
      <section className="grid gap-3" aria-labelledby="keys-h">
        <h2 id="keys-h" className="text-lg font-bold">API keys</h2>
        <div className="card overflow-x-auto">
          {keys.length === 0 ? <p className="p-5 text-sm text-ink-soft">No keys yet.</p> : (
            <table className="w-full min-w-[640px] text-sm">
              <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
                <tr><th className="py-2 pl-5">Name</th><th>Key</th><th>Can read</th><th>Last used</th><th className="pr-5"><span className="sr-only">Actions</span></th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {keys.map((k) => (
                  <tr key={k.id} className={k.revokedAt ? "text-ink-faint" : ""}>
                    <td className="py-2 pl-5 font-semibold">{k.name}<span className="block text-xs font-normal text-ink-faint">Made {when(k.createdAt)}</span></td>
                    <td className="font-mono text-xs">{k.prefix}…</td>
                    <td className="text-xs">{parseList(k.scopes, isApiScope).join(", ")}</td>
                    <td className="text-xs">{when(k.lastUsedAt)}</td>
                    <td className="py-2 pr-5 text-right">
                      {k.revokedAt ? <span className="text-xs">Revoked {when(k.revokedAt)}</span> : (
                        <DevForm action={revokeApiKey} submitLabel="Revoke" pendingLabel="Revoking…" className="grid justify-items-end gap-1" buttonClass="btn-ghost px-3 py-1.5 text-red-700" confirmText={`Revoke “${k.name}”? Anything using it stops working at once.`}>
                          <input type="hidden" name="id" value={k.id} />
                        </DevForm>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <details className="card p-5">
          <summary className="cursor-pointer font-bold">Create a key</summary>
          <DevForm action={createApiKey} submitLabel="Create key" pendingLabel="Creating…" className="mt-4 grid gap-3">
            <div>
              <label htmlFor="key-name" className="label">Name</label>
              <input id="key-name" name="name" maxLength={API_LIMITS.nameMax} className="input max-w-sm" placeholder="Tally sync" required />
            </div>
            <fieldset className="grid gap-1 text-sm">
              <legend className="label">It may read</legend>
              {Object.entries(API_SCOPES).map(([s, label]) => (
                <label key={s} className="flex items-start gap-2"><input type="checkbox" name="scopes" value={s} className="mt-1 accent-leaf-700" defaultChecked={s !== "orders:read"} /><span><b className="font-mono text-xs">{s}</b> · {label}</span></label>
              ))}
            </fieldset>
            <p className="text-xs text-ink-soft">A key with <b>orders:read</b> can see customers&apos; names, phone numbers and addresses. Give it only to tools you trust, and revoke keys you no longer use.</p>
          </DevForm>
        </details>
      </section>

      {/* ---------- Webhooks ---------- */}
      <section className="grid gap-3" aria-labelledby="hooks-h">
        <h2 id="hooks-h" className="text-lg font-bold">Webhooks</h2>
        <p className="max-w-3xl text-sm text-ink-soft">We send the order (with the customer&apos;s details) to your address when it&apos;s placed or changes status. Each one is tried once; after {API_LIMITS.webhookMaxFailures} failures in a row a webhook is paused.</p>
        {hooks.map((w) => (
          <div key={w.id} className="card grid gap-3 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="break-all font-mono text-sm">{w.url}</p>
                <p className="text-xs text-ink-soft">{w.events.split(",").join(", ")} · {w.active ? "On" : <b className="text-red-700">Paused</b>}{w.failCount ? ` · ${w.failCount} failure${w.failCount === 1 ? "" : "s"} in a row` : ""}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <DevForm action={testWebhook} submitLabel="Send test" pendingLabel="Sending…" className="grid gap-1" buttonClass="btn-ghost px-3 py-1.5"><input type="hidden" name="id" value={w.id} /></DevForm>
                <DevForm action={toggleWebhook} submitLabel={w.active ? "Pause" : "Turn on"} className="grid gap-1" buttonClass="btn-ghost px-3 py-1.5"><input type="hidden" name="id" value={w.id} /></DevForm>
                <DevForm action={deleteWebhook} submitLabel="Delete" pendingLabel="Deleting…" className="grid gap-1" buttonClass="btn-ghost px-3 py-1.5 text-red-700" confirmText="Delete this webhook?"><input type="hidden" name="id" value={w.id} /></DevForm>
              </div>
            </div>
            {w.deliveries.length > 0 && (
              <table className="w-full text-xs">
                <thead className="text-left text-ink-soft"><tr><th className="py-1">When</th><th>Event</th><th>Order</th><th>Result</th><th className="text-right">Time</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {w.deliveries.map((d) => (
                    <tr key={d.id}>
                      <td className="py-1">{when(d.createdAt)}</td><td className="font-mono">{d.event}</td><td>{d.ref ?? "—"}</td>
                      <td className={d.error ? "text-red-700" : "text-leaf-700"}>{d.error ?? `OK (${d.status})`}</td><td className="tnum text-right">{d.ms} ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ))}
        <details className="card p-5">
          <summary className="cursor-pointer font-bold">Add a webhook</summary>
          <DevForm action={createWebhook} submitLabel="Add webhook" pendingLabel="Adding…" className="mt-4 grid gap-3">
            <div>
              <label htmlFor="wh-url" className="label">Your address (https)</label>
              <input id="wh-url" name="url" type="url" className="input" placeholder="https://example.com/hooks/nutrifoodzee" required />
            </div>
            <fieldset className="grid gap-1 text-sm">
              <legend className="label">Send me</legend>
              {Object.entries(WEBHOOK_EVENTS).map(([e, label]) => (
                <label key={e} className="flex items-start gap-2"><input type="checkbox" name="events" value={e} defaultChecked className="mt-1 accent-leaf-700" /><span><b className="font-mono text-xs">{e}</b> · {label}</span></label>
              ))}
            </fieldset>
          </DevForm>
        </details>
      </section>

      {/* ---------- Docs ---------- */}
      <section className="card grid gap-4 p-5 text-sm" aria-labelledby="docs-h">
        <h2 id="docs-h" className="text-lg font-bold">API documentation (v1)</h2>
        <p>Base address <code className="font-mono">{base}</code>. Send the key in a header on every request. JSON in, JSON out; amounts come as paise (whole numbers) and as a rupee string; times are ISO 8601 in UTC. Up to 120 requests a minute per key. Fields may be added to v1 but are never renamed or removed.</p>
        <Code>{`curl -H "Authorization: Bearer nfz_…" ${base}/products`}</Code>
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-xs uppercase text-ink-soft"><tr><th className="py-2">Request</th><th>Needs</th><th>Returns</th></tr></thead>
          <tbody className="divide-y divide-line align-top">
            <tr><td className="py-2 font-mono text-xs">GET /products</td><td className="font-mono text-xs">products:read</td><td>Products on sale now, each with its packs: SKU, label, MRP, price and sellable stock.</td></tr>
            <tr><td className="py-2 font-mono text-xs">GET /stock</td><td className="font-mono text-xs">stock:read</td><td>Sellable units per SKU (unexpired, not recalled), for every active pack.</td></tr>
            <tr><td className="py-2 font-mono text-xs">GET /orders</td><td className="font-mono text-xs">orders:read</td><td>Orders, oldest first, {API_LIMITS.pageDefault} per page (<code>limit</code> up to {API_LIMITS.pageMax}). Filters: <code>created_after</code>, <code>changed_after</code> (status changed since), <code>status</code>. Pass <code>next_cursor</code> back as <code>cursor</code> for the next page; it&apos;s null on the last. Unpaid online orders are left out unless you ask for <code>status=PENDING_PAYMENT</code>.</td></tr>
            <tr><td className="py-2 font-mono text-xs">GET /orders/NFZ-100001</td><td className="font-mono text-xs">orders:read</td><td>One order: status, payment, customer, delivery address, items with HSN and GST rate, totals, courier and AWB.</td></tr>
          </tbody>
        </table>
        <p><b>Errors</b> come as <code>{`{"error":{"code":"…","message":"…"}}`}</code>: 400 bad filter, 401 missing or wrong key, 403 revoked key or missing permission, 404 not found, 429 too many requests (wait for <code>Retry-After</code> seconds).</p>

        <h3 className="font-bold">Webhooks</h3>
        <p>We POST JSON like this to your address. Answer with any 2xx within 5 seconds; redirects aren&apos;t followed.</p>
        <Code>{`{
  "id": "evt_…",
  "event": "order.status_changed",
  "created_at": "2026-12-07T10:15:00.000Z",
  "data": { "order": { "number": "NFZ-100001", "status": "SHIPPED", … }, "previous_status": "PACKED" }
}`}</Code>
        <p>Check every delivery is really from us: compute HMAC-SHA256 of <code>timestamp + &quot;.&quot; + raw body</code> with your signing secret and compare it with <code>X-NFZ-Signature</code> (after <code>sha256=</code>). Refuse it if <code>X-NFZ-Timestamp</code> is more than 5 minutes old. Each delivery also has <code>X-NFZ-Event</code> and a unique <code>X-NFZ-Delivery</code> id, so you can ignore repeats.</p>
        <Code>{`// Node.js
const crypto = require("crypto");
function fromNutriFoodzee(rawBody, headers, secret) {
  const ts = Number(headers["x-nfz-timestamp"]);
  if (Math.abs(Date.now() / 1000 - ts) > 300) return false;
  const want = "sha256=" + crypto.createHmac("sha256", secret).update(ts + "." + rawBody).digest("hex");
  const got = String(headers["x-nfz-signature"] || "");
  return want.length === got.length && crypto.timingSafeEqual(Buffer.from(want), Buffer.from(got));
}`}</Code>
        <p className="text-xs text-ink-soft">“Send test” posts a <code>ping</code> event with no customer data.</p>
      </section>
    </div>
  );
}
