import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { canSend } from "@/lib/marketing/campaigns";
import { MESSAGE_TEMPLATES, WHATSAPP_TRANSLATIONS } from "@/lib/messaging/messageTemplates";
import { applyOverride, canSwitchOff, fillWording, PARAM_EXAMPLE, PARAM_LABEL } from "@/lib/messaging/messageTemplateRules";
import { allOverrides } from "@/lib/messaging/messageOverrides";
import { messagingMode } from "@/lib/messaging/notify";
import { resetMessageTemplate, saveMessageTemplate, sendTestMessage } from "../../../messageTemplateActions";
import { pageGuard } from "../../guard";
import { ActionForm } from "../../suppliers/ActionForm";

export const metadata = { title: "Message template" };

const ist = (d: Date) => d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const STATUS_PILL: Record<string, string> = { SENT: "bg-leaf-100 text-leaf-800", FAILED: "bg-red-100 text-red-800", LOGGED: "bg-line text-ink-soft", OFF: "border border-line bg-white text-ink-soft" };

export default async function MessageTemplatePage({ params }: { params: Promise<{ key: string }> }) {
  const me = await pageGuard("customers");
  const { key } = await params;
  if (!Object.hasOwn(MESSAGE_TEMPLATES, key)) notFound();
  const base = MESSAGE_TEMPLATES[key];
  const ov = (await allOverrides()).get(key) ?? null;
  const spec = applyOverride(base, ov);
  const names = base.whatsapp?.params ?? base.sms?.params ?? ["message"];
  const editor = canSend(me.role);
  const switchable = canSwitchOff(key, base);
  const mode = messagingMode();
  const recent = await db.notification.findMany({
    where: key === "broadcast" ? { OR: [{ template: { startsWith: "broadcast:" } }, { template: "broadcast_test" }], channel: { in: ["WHATSAPP", "SMS"] } } : { template: key, channel: { in: ["WHATSAPP", "SMS"] } },
    orderBy: { createdAt: "desc" },
    take: 10,
    select: { id: true, channel: true, status: true, createdAt: true, body: true },
  });
  const codeTr = WHATSAPP_TRANSLATIONS[key];
  const example = fillWording(spec.sample, names.map((n) => PARAM_EXAMPLE[n]));
  const dis = !editor;

  return (
    <div className="grid max-w-4xl gap-5">
      <div>
        <Link href="/admin/messages" className="text-sm text-ink-soft hover:underline">← Message templates</Link>
        <h1 className="flex flex-wrap items-center gap-2 page-title">
          <span className="font-mono text-xl">{key}</span>
          {ov?.isOff ? <span className="pill bg-line text-sm text-ink-soft">Off</span> : <span className="pill bg-leaf-100 text-sm text-leaf-800">On</span>}
          {base.category === "MARKETING" && <span className="pill bg-grain-100 text-sm text-grain-700">Offers</span>}
        </h1>
        <p className="text-sm text-ink-soft">Meta category: {base.category.toLowerCase()}{base.secret ? " · carries a code: masked in Messages sent" : ""}{!switchable ? " · always sent (customers need it)" : ""}.</p>
      </div>

      <section className="card grid gap-2 p-5 text-sm" aria-labelledby="vars-h">
        <h2 id="vars-h" className="font-bold">Variables (filled by the store, in this order)</h2>
        {names.length ? (
          <ul className="grid gap-1">{names.map((n, i) => <li key={n}><code>{`{{${i + 1}}}`}</code> = {PARAM_LABEL[n]} <span className="text-ink-soft">· e.g. {PARAM_EXAMPLE[n]}</span></li>)}</ul>
        ) : <p className="text-ink-soft">None.</p>}
        <p className="text-xs text-ink-soft">The approved template in Meta (and DLT for SMS) must have exactly these variables in this order. You can change the words around them.</p>
      </section>

      <ActionForm action={saveMessageTemplate} submitLabel="Save" className="card grid gap-4 p-5">
        <input type="hidden" name="key" value={key} />
        <h2 className="font-bold">Settings</h2>
        <fieldset disabled={dis} className="grid gap-4">
          <div>
            <label className="label" htmlFor="wording">Wording</label>
            <textarea id="wording" name="wording" rows={4} maxLength={1024} defaultValue={spec.sample} className="input" />
            <p className="mt-1 text-xs text-ink-soft">
              Keep this the same as the template body Meta approved. When it doesn&rsquo;t carry the store&rsquo;s whole text as a variable, Messages sent shows this wording filled in.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
            <div><label className="label" htmlFor="waName">WhatsApp template name</label><input id="waName" name="waName" defaultValue={spec.whatsapp?.name ?? ""} placeholder={base.whatsapp?.name ?? "none"} className="input font-mono" /></div>
            <div><label className="label" htmlFor="waLanguage">Language</label><input id="waLanguage" name="waLanguage" defaultValue={spec.whatsapp?.language ?? "en"} className="input font-mono" /></div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="taName">Tamil template name <span className="font-normal normal-case">(language ta)</span></label>
              <input id="taName" name="taName" defaultValue={ov?.taName ?? ""} placeholder={codeTr?.ta?.name ?? "not approved yet"} className="input font-mono" />
            </div>
            <div>
              <label className="label" htmlFor="hiName">Hindi template name <span className="font-normal normal-case">(language hi)</span></label>
              <input id="hiName" name="hiName" defaultValue={ov?.hiName ?? ""} placeholder={codeTr?.hi?.name ?? "not approved yet"} className="input font-mono" />
            </div>
          </div>
          <p className="-mt-2 text-xs text-ink-soft">Customers who chose தமிழ் or हिन्दी on the store get these instead of the English template. Fill one in only after Meta approves it.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label className="label" htmlFor="sms">MSG91 template id <span className="font-normal normal-case">(SMS)</span></label><input id="sms" name="smsTemplateId" defaultValue={ov?.smsTemplateId ?? ""} placeholder={base.sms?.msg91TemplateId || "none"} className="input font-mono" /></div>
            <div><label className="label" htmlFor="dlt">DLT template id</label><input id="dlt" name="dltTemplateId" defaultValue={ov?.dltTemplateId ?? ""} placeholder={base.sms?.dltTemplateId || "none"} className="input font-mono" /></div>
          </div>
          {switchable ? (
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="isOff" defaultChecked={ov?.isOff} className="mt-1" /> <span>Switch this message off. Nothing is sent; Messages sent records it as &ldquo;off&rdquo;.</span></label>
          ) : null}
        </fieldset>
        {!editor && <p className="text-sm text-ink-soft">Only admins and managers can change messages.</p>}
      </ActionForm>

      {editor && ov && (
        <ActionForm action={resetMessageTemplate} submitLabel="Reset to built-in" buttonClass="btn-ghost" className="flex flex-wrap items-center gap-3" confirmText={`Reset ${key} to the built-in template name, ids and wording${ov.isOff ? " and switch it back on" : ""}?`}>
          <input type="hidden" name="key" value={key} />
          <p className="text-sm text-ink-soft">Last changed by {ov.updatedBy}.</p>
        </ActionForm>
      )}

      <section className="card grid gap-3 p-5 text-sm" aria-labelledby="meta-h">
        <h2 id="meta-h" className="font-bold">Submitting it to Meta</h2>
        <dl className="grid gap-2 sm:grid-cols-[10rem_1fr]">
          <dt className="text-ink-soft">Name</dt><dd className="font-mono">{spec.whatsapp?.name || "—"}</dd>
          <dt className="text-ink-soft">Category</dt><dd>{base.category}</dd>
          <dt className="text-ink-soft">Language</dt><dd className="font-mono">{spec.whatsapp?.language ?? "en"}</dd>
          <dt className="text-ink-soft">Body</dt><dd className="whitespace-pre-wrap rounded-lg bg-paper p-2">{spec.sample}</dd>
          <dt className="text-ink-soft">Sample values</dt><dd>{names.map((n, i) => `{{${i + 1}}} ${PARAM_EXAMPLE[n]}`).join(" · ") || "—"}</dd>
          <dt className="text-ink-soft">Customer sees</dt><dd className="whitespace-pre-wrap">{example}</dd>
        </dl>
        {base.whatsapp?.otpButton && <p className="text-xs text-ink-soft">Authentication template with a &ldquo;Copy code&rdquo; button.</p>}
      </section>

      {editor && !base.secret && (
        <ActionForm action={sendTestMessage} submitLabel="Send me a test" buttonClass="btn-ghost" className="card flex flex-wrap items-end gap-3 p-5">
          <input type="hidden" name="key" value={key} />
          <div>
            <label className="label" htmlFor="ch">Channel</label>
            <select id="ch" name="channel" className="input" defaultValue="WHATSAPP">
              <option value="WHATSAPP">WhatsApp{mode.whatsapp === "log-only" ? " (not connected)" : ""}</option>
              {spec.sms?.msg91TemplateId && <option value="SMS">SMS{mode.sms === "log-only" ? " (not connected)" : ""}</option>}
            </select>
          </div>
          <p className="basis-full text-xs text-ink-soft">Goes to your own number ({me.phone}) with the example values.</p>
        </ActionForm>
      )}

      <section className="card overflow-x-auto" aria-labelledby="recent-h">
        <h2 id="recent-h" className="border-b border-line px-5 py-3 font-bold">Recent sends</h2>
        {recent.length === 0 ? <p className="px-5 py-3 text-sm text-ink-soft">None yet.</p> : (
          <table className="w-full text-sm">
            <caption className="sr-only">Recent sends of {key}</caption>
            <tbody className="divide-y divide-line">
              {recent.map((n) => (
                <tr key={n.id} className="align-top">
                  <td className="whitespace-nowrap px-5 py-2 text-xs text-ink-soft">{ist(n.createdAt)}</td>
                  <td className="py-2 text-xs">{n.channel === "SMS" ? "SMS" : "WhatsApp"}</td>
                  <td className="py-2"><span className={`pill ${STATUS_PILL[n.status] ?? "bg-line"}`}>{n.status.toLowerCase()}</span></td>
                  <td className="px-5 py-2 text-xs text-ink-soft">{base.secret ? <span>Text hidden: this message carries a code.</span> : <span className="line-clamp-2">{n.body}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="border-t border-line px-5 py-2 text-xs"><Link href={`/admin/notifications?template=${encodeURIComponent(key)}`} className="text-leaf-700 underline">All in Messages sent</Link></p>
      </section>
    </div>
  );
}
