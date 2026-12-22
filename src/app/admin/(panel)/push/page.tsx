import { db } from "@/lib/core/db";
import { currentUser } from "@/lib/auth/auth";
import { getSettings } from "@/lib/core/settings";
import { PUSH_LIMITS } from "@/lib/messaging/webPushRules";
import { sendPushCampaign } from "../../pushActions";
import { pageGuard } from "../guard";
import { ActionForm } from "../suppliers/ActionForm";

export const metadata = { title: "Push notifications" };

const KIND = { ORDER: "Order update", CAMPAIGN: "Offer / news", TEST: "Test" } as const;
const when = (d: Date) => d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });

export default async function PushPage() {
  await pageGuard("customers");
  const [me, settings, total, linked, offers, orders, messages, orderStats] = await Promise.all([
    currentUser(),
    getSettings(),
    db.pushSubscription.count(),
    db.pushSubscription.count({ where: { userId: { not: null } } }),
    db.pushSubscription.count({ where: { offers: true } }),
    db.pushSubscription.count({ where: { userId: { not: null }, orders: true } }),
    db.pushMessage.findMany({ where: { kind: { not: "ORDER" } }, orderBy: { createdAt: "desc" }, take: 20 }),
    db.pushMessage.aggregate({ where: { kind: "ORDER", createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } }, _count: true, _sum: { sent: true, failed: true } }),
  ]);
  const keys = process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY ? "env" : process.env.NODE_ENV === "production" ? "missing" : "dev";
  const canSend = me && ["ADMIN", "MANAGER"].includes(me.role) && settings.pushOn === 1 && keys !== "missing";
  return (
    <div className="grid max-w-4xl gap-6">
      <div>
        <h1 className="page-title">Push notifications</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Shoppers can allow notifications from the site on their phone or computer (on the order page and in My account). Signed-in customers get their order updates
          {settings.pushOrderUpdates ? "" : " (switched off in Settings)"}; everyone who ticked &ldquo;Offers and news&rdquo; gets what you send here.
        </p>
      </div>
      {settings.pushOn !== 1 && <p className="rounded-lg bg-grain-50 px-3 py-2 text-sm">Push is switched off in Settings → &ldquo;Browser push notifications&rdquo;.</p>}
      {keys === "missing" && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">VAPID keys are not set, so push is off. Run <code>npx tsx scripts/setup/make-vapid-keys.ts</code> and add the three VAPID_ values to the server environment.</p>}
      {keys === "dev" && <p className="rounded-lg bg-grain-50 px-3 py-2 text-sm">Development: using a key pair kept in the database. Set VAPID keys in production; subscriptions made with these dev keys won&rsquo;t work there.</p>}

      <dl className="grid gap-3 sm:grid-cols-4">
        {[["Devices", total], ["Signed-in customers", linked], ["Get order updates", orders], ["Get offers", offers]].map(([l, n]) => (
          <div key={l} className="card p-4"><dt className="text-xs uppercase text-ink-soft">{l}</dt><dd className="tnum text-2xl font-bold">{n}</dd></div>
        ))}
      </dl>
      <p className="-mt-3 text-xs text-ink-soft">Order updates, last 30 days: {orderStats._count} sent to {orderStats._sum.sent ?? 0} device{orderStats._sum.sent === 1 ? "" : "s"}{orderStats._sum.failed ? `, ${orderStats._sum.failed} failed` : ""}.</p>

      <section className="card p-5" aria-labelledby="send-h">
        <h2 id="send-h" className="font-bold">Send an offer or news</h2>
        {canSend ? (
          <ActionForm action={sendPushCampaign} submitLabel={`Send to ${offers} device${offers === 1 ? "" : "s"}`} pendingLabel="Sending…" resetOnOk confirmText="Send this notification now? It can't be taken back." className="mt-3 grid gap-3">
            <div><label className="label" htmlFor="pt">Title</label><input id="pt" name="title" required minLength={3} maxLength={PUSH_LIMITS.title} placeholder="Pongal offer: 15% off" className="input" /></div>
            <div><label className="label" htmlFor="pb">Message</label><textarea id="pb" name="body" required minLength={3} maxLength={PUSH_LIMITS.body} rows={2} placeholder="All millet noodles and pasta, till Sunday." className="input" /></div>
            <div><label className="label" htmlFor="pu">Opens</label><input id="pu" name="url" maxLength={300} placeholder="/c/noodles-pasta" className="input" /><p className="mt-1 text-xs text-ink-soft">A page on this site, starting with /. Empty opens the home page.</p></div>
            <fieldset className="flex flex-wrap gap-4 text-sm">
              <legend className="label">Who</legend>
              <label className="flex items-center gap-2"><input type="radio" name="audience" value="all" defaultChecked /> Everyone who allowed offers</label>
              <label className="flex items-center gap-2"><input type="radio" name="audience" value="customers" /> Signed-in customers only</label>
            </fieldset>
            <p className="text-xs text-ink-soft">At most 2 a day. Keep it short: phones show about 40 characters of title and 2 lines of message.</p>
          </ActionForm>
        ) : (
          <p className="mt-2 text-sm text-ink-soft">{me && !["ADMIN", "MANAGER"].includes(me.role) ? "Only admins and managers can send push notifications." : "Sending is not available until push is switched on and keys are set."}</p>
        )}
      </section>

      <section className="card overflow-x-auto" aria-labelledby="sent-h">
        <h2 id="sent-h" className="border-b border-line px-5 py-3 font-bold">Sent</h2>
        {messages.length === 0 ? <p className="px-5 py-3 text-sm text-ink-soft">Nothing sent yet.</p> : (
          <table className="w-full text-sm">
            <caption className="sr-only">Push notifications sent</caption>
            <thead className="text-left text-xs uppercase text-ink-soft"><tr><th scope="col" className="px-5 py-2">When</th><th scope="col">Notification</th><th scope="col" className="text-right">Sent</th><th scope="col" className="px-5 text-right">Failed</th></tr></thead>
            <tbody className="divide-y divide-line">
              {messages.map((m) => (
                <tr key={m.id} className="align-top">
                  <td className="whitespace-nowrap px-5 py-2 text-xs text-ink-soft">{when(m.createdAt)}<span className="block">{KIND[m.kind as keyof typeof KIND] ?? m.kind} · {m.createdBy}</span></td>
                  <td className="py-2"><b>{m.title}</b><span className="block text-ink-soft">{m.body}</span><span className="block font-mono text-xs text-ink-faint">{m.url}</span></td>
                  <td className="tnum py-2 text-right">{m.sent}</td>
                  <td className="tnum px-5 py-2 text-right">{m.failed}{m.removed ? <span className="block text-xs text-ink-soft">{m.removed} removed</span> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
