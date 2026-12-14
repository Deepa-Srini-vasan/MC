import Link from "next/link";
import { notFound } from "next/navigation";
import { pageGuard } from "../../../guard";
import { ActionForm } from "../../../products/ActionForm";
import { saveTranslations } from "../../../../translationActions";
import { completeness, isTrKind, loadItems, TR_FIELDS, TR_LOCALES, TR_TAB_LABEL } from "../../spec";

export const metadata = { title: "Edit translation" };

/** English on the left, Tamil and Hindi beside it, field by field. */
export default async function EditTranslation({ params }: { params: Promise<{ kind: string; id: string }> }) {
  await pageGuard("products");
  const { kind, id } = await params;
  if (!isTrKind(kind)) notFound();
  const [item] = await loadItems(kind, id);
  if (!item) notFound();

  return (
    <div className="grid max-w-7xl gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href={`/admin/translations?tab=${kind}`} className="text-sm text-leaf-700 underline">← Translations · {TR_TAB_LABEL[kind]}</Link>
          <h1 className="text-2xl font-bold">{item.title}</h1>
          <p className="text-sm text-ink-soft">
            {TR_LOCALES.map((l) => {
              const c = completeness(kind, item, l.code);
              return <span key={l.code} className="mr-3">{l.native}: <span className="tnum">{c.done}/{c.total}</span> fields</span>;
            })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          {TR_LOCALES.map((l) => (
            <a key={l.code} href={`/${l.code}${item.slug}`} target="_blank" rel="noreferrer" className="btn-ghost !px-4 !py-1.5">View {l.label} page ↗</a>
          ))}
        </div>
      </div>

      <ActionForm action={saveTranslations} className="grid gap-4" messageClassName="sticky bottom-20">
        <input type="hidden" name="kind" value={kind} />
        <input type="hidden" name="id" value={item.id} />
        {TR_FIELDS[kind].map((f) => {
          const en = item.english[f.key] ?? "";
          const rows = f.multiline ? Math.min(14, Math.max(3, Math.ceil(en.length / 70) + en.split("\n").length)) : 1;
          return (
            <section key={f.key} className="card grid gap-3 p-4 lg:grid-cols-3" aria-labelledby={`h-${f.key}`}>
              <div>
                <h2 id={`h-${f.key}`} className="label">{f.label} · English</h2>
                {en ? <p className="whitespace-pre-wrap rounded-lg bg-paper px-3 py-2 text-sm">{en}</p> : <p className="text-sm italic text-ink-soft">No English text.</p>}
                {f.hint && <p className="mt-1 text-xs text-ink-soft">{f.hint}</p>}
              </div>
              {TR_LOCALES.map((l) => {
                const name = `${l.code}.${f.key}`;
                const value = item.tr[l.code]?.[f.key] ?? "";
                return (
                  <div key={l.code}>
                    <label htmlFor={name} className="label">{f.label} · {l.label} ({l.native})</label>
                    {f.multiline ? (
                      <textarea id={name} name={name} defaultValue={value} rows={rows} lang={l.htmlLang} className="input w-full" placeholder={en ? "Empty = English" : ""} />
                    ) : (
                      <input id={name} name={name} defaultValue={value} lang={l.htmlLang} className="input w-full" placeholder={en ? "Empty = English" : ""} />
                    )}
                  </div>
                );
              })}
            </section>
          );
        })}
        <div className="sticky bottom-4 z-10 flex justify-end">
          <button className="btn-primary shadow-lg">Save translations</button>
        </div>
      </ActionForm>
    </div>
  );
}
