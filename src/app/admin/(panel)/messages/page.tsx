import Link from "next/link";
import { db } from "@/lib/core/db";
import { MESSAGE_TEMPLATES } from "@/lib/messaging/messageTemplates";
import { applyOverride, groupKeys, overrideState } from "@/lib/messaging/messageTemplateRules";
import { allOverrides, baseKey } from "@/lib/messaging/messageOverrides";
import { messagingMode } from "@/lib/messaging/notify";
import { getSettings } from "@/lib/core/settings";
import { welcomeSummary } from "@/lib/marketing/welcome";
import { pageGuard } from "../guard";

export const metadata = { title: "Message templates" };

const STATE_PILL = {
  off: { label: "Off", cls: "bg-line text-ink-soft" },
  changed: { label: "Changed", cls: "bg-sky-100 text-ink" },
  default: { label: "Built-in", cls: "border border-line bg-white text-ink-soft" },
};

export default async function MessageTemplates() {
  await pageGuard("customers");
  const since = new Date(Date.now() - 7 * 86_400_000);
  const [overrides, counts, s, welcome] = await Promise.all([
    allOverrides(),
    db.notification.groupBy({ by: ["template", "status"], where: { createdAt: { gte: since }, channel: { in: ["WHATSAPP", "SMS"] } }, _count: { _all: true } }),
    getSettings(),
    welcomeSummary(),
  ]);
  const stats = new Map<string, { sent: number; failed: number }>();
  for (const c of counts) {
    const k = baseKey(c.template);
    const s = stats.get(k) ?? { sent: 0, failed: 0 };
    if (c.status === "FAILED") s.failed += c._count._all;
    else if (c.status !== "OFF") s.sent += c._count._all;
    stats.set(k, s);
  }
  const mode = messagingMode();
  const groups = groupKeys(Object.keys(MESSAGE_TEMPLATES));
  const failing = [...stats.values()].reduce((n, x) => n + x.failed, 0);

  return (
    <div className="grid max-w-6xl gap-5">
      <div>
        <Link href="/admin/customers" className="text-sm text-ink-soft hover:underline">← Customers</Link>
        <h1 className="page-title">Message templates</h1>
        <p className="text-sm text-ink-soft">
          Every WhatsApp and SMS message the store sends. WhatsApp only delivers templates Meta has approved, and SMS needs DLT-approved templates, so
          the wording itself is approved there. Here you connect each message to its approved template, keep the wording in step, add Tamil and Hindi
          versions, switch optional messages off, and send yourself a test. Emails are in <Link href="/admin/emails" className="underline">Email templates</Link>.
        </p>
      </div>

      <p role="note" className={`rounded-xl px-4 py-3 text-sm ${mode.whatsapp === "log-only" || mode.sms === "log-only" ? "bg-grain-50 text-grain-700" : "bg-leaf-50 text-leaf-800"}`}>
        WhatsApp: <b>{mode.whatsapp === "log-only" ? "not connected" : "connected"}</b> · SMS: <b>{mode.sms === "log-only" ? "not connected" : "connected (MSG91)"}</b>.
        {(mode.whatsapp === "log-only" || mode.sms === "log-only") && " Until a provider is connected, its messages are only recorded in Messages sent."}
        {failing > 0 && <> {failing} message{failing === 1 ? "" : "s"} failed in the last 7 days: <Link href="/admin/notifications?status=FAILED" className="underline">see why</Link>.</>}
      </p>

      <section className="card grid gap-3 p-5" aria-labelledby="welcome-h">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="welcome-h" className="text-lg font-bold">Welcome messages</h2>
            <p className="text-sm text-ink-soft">
              {s.welcomeMessagesOn
                ? <>New accounts get the <Link href="/admin/messages/welcome" className="underline">WhatsApp welcome</Link> and the <Link href="/admin/emails/welcome" className="underline">Welcome email</Link> about {s.welcomeDelayMinutes} minutes after sign-up{s.welcomeFollowupDays > 0 ? <>, and the <Link href="/admin/emails/welcome_followup" className="underline">follow-up email</Link> after {s.welcomeFollowupDays} days if they haven&rsquo;t ordered</> : null}. Never sent to people who opted out of offers or to business buyers.</>
                : <>Turned off: new accounts get no welcome messages.</>}
              {overrides.get("welcome")?.isOff && s.welcomeMessagesOn ? " The WhatsApp welcome is switched off, so only the emails go out." : ""}
            </p>
          </div>
          <span className={`pill ${s.welcomeMessagesOn ? "bg-leaf-100 text-leaf-800" : "bg-line text-ink-soft"}`}>{s.welcomeMessagesOn ? "On" : "Off"}</span>
        </div>
        <dl className="grid grid-cols-3 gap-3 text-center">
          {[["New accounts", welcome.signups], ["Welcomed", welcome.welcomed], ["Follow-ups sent", welcome.followups]].map(([l, n]) => (
            <div key={l} className="rounded-lg bg-paper p-3"><dt className="text-xs text-ink-soft">{l}</dt><dd className="text-xl font-bold">{n}</dd></div>
          ))}
        </dl>
        <p className="text-xs text-ink-soft">Last 30 days. Timing and on/off are in <Link href="/admin/settings#welcomeMessagesOn" className="underline">Settings</Link>.</p>
      </section>

      {groups.map((g) => (
        <section key={g.title} className="card overflow-x-auto" aria-labelledby={`g-${g.title}`}>
          <h2 id={`g-${g.title}`} className="border-b border-line px-5 py-3 font-bold">{g.title}</h2>
          <table className="w-full min-w-[760px] text-sm">
            <caption className="sr-only">{g.title} messages</caption>
            <thead className="text-left text-xs uppercase text-ink-soft">
              <tr><th scope="col" className="px-5 py-2">Message</th><th scope="col">WhatsApp template</th><th scope="col">SMS</th><th scope="col" className="text-right">Last 7 days</th><th scope="col" className="px-5">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {g.keys.map((key) => {
                const ov = overrides.get(key);
                const spec = applyOverride(MESSAGE_TEMPLATES[key], ov);
                const st = STATE_PILL[overrideState(ov)];
                const n = stats.get(key);
                return (
                  <tr key={key} className="align-top">
                    <td className="px-5 py-2">
                      <Link href={`/admin/messages/${key}`} className="font-mono text-xs font-semibold text-leaf-700 underline">{key}</Link>
                      <p className="mt-0.5 line-clamp-2 max-w-md text-xs text-ink-soft">{spec.sample}</p>
                    </td>
                    <td className="py-2 font-mono text-xs">{spec.whatsapp?.name || <span className="text-ink-faint">—</span>}{ov?.taName || ov?.hiName ? <span className="block text-ink-soft">+ {[ov.taName && "ta", ov.hiName && "hi"].filter(Boolean).join(", ")}</span> : null}</td>
                    <td className="py-2 text-xs">{spec.sms?.msg91TemplateId ? "Yes" : <span className="text-ink-faint">—</span>}</td>
                    <td className="tnum py-2 text-right text-xs">{n ? <>{n.sent}{n.failed ? <span className="block text-red-700">{n.failed} failed</span> : null}</> : <span className="text-ink-faint">0</span>}</td>
                    <td className="px-5 py-2"><span className={`pill ${st.cls}`}>{st.label}</span>{spec.category === "MARKETING" && <span className="pill ml-1 bg-grain-100 text-grain-700">Offers</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}
