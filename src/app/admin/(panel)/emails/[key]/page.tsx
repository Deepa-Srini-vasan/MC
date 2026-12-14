import Link from "next/link";
import { notFound } from "next/navigation";
import { pageGuard } from "../../guard";
import { emailContent } from "@/lib/email";
import { siteUrl } from "@/lib/site";
import { canSend } from "@/lib/campaigns";
import { EMAIL_DEFS, VAR_HELP, defaultContent, isEmailKey } from "@/lib/emailTemplates";
import { resetEmailTemplate } from "../../../emailActions";
import { EmailEditor } from "../EmailEditor";

export async function generateMetadata({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  return { title: isEmailKey(key) ? `Email: ${EMAIL_DEFS[key].label}` : "Email template" };
}

export default async function EditEmail({ params }: { params: Promise<{ key: string }> }) {
  const me = await pageGuard("customers");
  const { key } = await params;
  if (!isEmailKey(key)) notFound();
  const def = EMAIL_DEFS[key];
  const t = await emailContent(key);
  const editor = canSend(me.role);

  return (
    <div className="grid gap-5">
      <div>
        <Link href="/admin/emails" className="text-sm text-ink-soft hover:underline">← Email templates</Link>
        <h1 className="text-2xl font-bold">{def.label} email</h1>
        <p className="text-sm text-ink-soft">{def.when} {def.marketing ? "Counts as offers: not sent to customers who opted out, and has an unsubscribe link." : "A service message: sent to every customer with an email address."}</p>
      </div>
      <EmailEditor
        emailKey={key}
        initial={t.content}
        defaults={defaultContent(key)}
        enabled={t.enabled}
        marketing={def.marketing}
        vars={def.vars.map((v) => ({ name: v, label: VAR_HELP[v].label, url: !!VAR_HELP[v].url }))}
        siteUrl={siteUrl()}
        readOnly={!editor}
        testTo={me.email ?? ""}
      />
      {editor && t.edited && (
        <form action={resetEmailTemplate} className="justify-self-start">
          <input type="hidden" name="key" value={key} />
          <button className="text-sm text-ink-soft underline hover:text-ink">Go back to the built-in wording</button>
        </form>
      )}
    </div>
  );
}
