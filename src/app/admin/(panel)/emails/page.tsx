import Link from "next/link";
import { pageGuard } from "../guard";
import { emailContent } from "@/lib/messaging/email";
import { messagingMode } from "@/lib/messaging/notify";
import { getSettings } from "@/lib/core/settings";
import { welcomeSummary } from "@/lib/marketing/welcome";
import { canSend } from "@/lib/marketing/campaigns";
import { EMAIL_DEFS, EMAIL_KEYS } from "@/lib/messaging/emailTemplates";
import { toggleEmailTemplate } from "../../emailActions";

export const metadata = { title: "Email templates" };

const ist = (d: Date) => d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export default async function EmailTemplates() {
  const me = await pageGuard("customers");
  const editor = canSend(me.role);
  const [rows, s, welcome] = await Promise.all([
    Promise.all(EMAIL_KEYS.map(async (key) => ({ key, def: EMAIL_DEFS[key], ...(await emailContent(key)) }))),
    getSettings(),
    welcomeSummary(),
  ]);
  const live = messagingMode().email !== "log-only";

  return (
    <div className="grid gap-5">
      <div>
        <Link href="/admin/customers" className="text-sm text-ink-soft hover:underline">← Customers</Link>
        <h1 className="page-title">Email templates</h1>
        <p className="text-sm text-ink-soft">The emails customers get from the store. Change the wording, turn one off, or send yourself a test.</p>
      </div>

      {!live && (
        <p role="note" className="rounded-xl bg-grain-50 px-4 py-3 text-sm text-grain-700">
          No email provider is set up yet, so emails are only recorded in <Link href="/admin/notifications?channel=EMAIL" className="underline">Messages sent</Link>, not delivered.
          To send for real, set <code>RESEND_API_KEY</code> and <code>EMAIL_FROM</code> (a sender on your verified domain) on the server.
        </p>
      )}

      <section className="card grid gap-3 p-5" aria-labelledby="welcome-h">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="welcome-h" className="text-lg font-bold">Welcome series</h2>
            <p className="text-sm text-ink-soft">
              {s.welcomeMessagesOn
                ? <>New accounts get a WhatsApp welcome and the Welcome email about {s.welcomeDelayMinutes} minutes after sign-up{s.welcomeFollowupDays > 0 ? <>, then the follow-up email after {s.welcomeFollowupDays} days if they haven&apos;t ordered</> : null}. Never sent to people who opted out of offers or to business buyers.</>
                : <>Turned off: new accounts get no welcome messages.</>}
            </p>
          </div>
          <span className={`pill ${s.welcomeMessagesOn ? "bg-leaf-100 text-leaf-800" : "bg-line text-ink-soft"}`}>{s.welcomeMessagesOn ? "On" : "Off"}</span>
        </div>
        <dl className="grid grid-cols-3 gap-3 text-center">
          {[["New accounts", welcome.signups], ["Welcomed", welcome.welcomed], ["Follow-ups sent", welcome.followups]].map(([l, n]) => (
            <div key={l} className="rounded-2xl bg-paper p-3"><dt className="text-xs text-ink-soft">{l}</dt><dd className="text-xl font-bold">{n}</dd></div>
          ))}
        </dl>
        <p className="text-xs text-ink-soft">Last 30 days. Timing and on/off are in <Link href="/admin/settings#welcomeMessagesOn" className="underline">Settings</Link>.</p>
      </section>

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">Email templates</caption>
          <thead className="bg-paper text-left text-xs uppercase tracking-wide text-ink-soft">
            <tr><th scope="col" className="px-4 py-3">Email</th><th scope="col" className="px-4">Type</th><th scope="col" className="px-4">Wording</th><th scope="col" className="px-4">Status</th><th scope="col" className="px-4"><span className="sr-only">Actions</span></th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-line align-top">
                <td className="px-4 py-3">
                  <Link href={`/admin/emails/${r.key}`} className="font-bold hover:underline">{r.def.label}</Link>
                  <p className="text-xs text-ink-soft">{r.def.when}</p>
                  <p className="mt-1 text-xs text-ink-soft">Subject: {r.content.subject}</p>
                </td>
                <td className="px-4 py-3">{r.def.marketing ? <span className="pill bg-grain-100 text-grain-700">Offers</span> : <span className="pill bg-line text-ink-soft">Service</span>}</td>
                <td className="px-4 py-3 text-xs">{r.edited ? <>Edited{r.updatedAt ? <><br /><span className="text-ink-soft">{ist(r.updatedAt)}</span></> : null}</> : <span className="text-ink-soft">Built-in</span>}</td>
                <td className="px-4 py-3">{r.enabled ? <span className="pill bg-leaf-100 text-leaf-800">On</span> : <span className="pill bg-line text-ink-soft">Off</span>}</td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap justify-end gap-2">
                    <Link href={`/admin/emails/${r.key}`} className="btn-ghost px-3 py-1.5 text-sm">{editor ? "Edit" : "View"}</Link>
                    {editor && (
                      <form action={toggleEmailTemplate}>
                        <input type="hidden" name="key" value={r.key} />
                        <input type="hidden" name="on" value={r.enabled ? "0" : "1"} />
                        <button className="btn-ghost px-3 py-1.5 text-sm" aria-label={`${r.enabled ? "Turn off" : "Turn on"} ${r.def.label}`}>{r.enabled ? "Turn off" : "Turn on"}</button>
                      </form>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-ink-soft">Order emails go out with the WhatsApp updates, only to customers who gave an email address. Offer emails carry an unsubscribe link.</p>
    </div>
  );
}
