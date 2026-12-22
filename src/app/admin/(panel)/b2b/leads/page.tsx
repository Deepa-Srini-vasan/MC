import { db } from "@/lib/core/db";
import { updateLead } from "../../../actions";
import { pageGuard } from "../../guard";
import { DeleteButton } from "../../DeleteButton";
import { deleteLead } from "../../../deleteActions";
import { B2BTabs, b2bCounts } from "../B2BTabs";

export const metadata = { title: "Leads" };
const STATUSES = ["NEW", "CONTACTED", "CONVERTED", "CLOSED"];
const TYPE_LABEL: Record<string, string> = { DISTRIBUTOR: "Distributor", RETAILER: "Retailer", CORPORATE_GIFTING: "Corporate gifting", INSTITUTION: "Institution" };

export default async function Leads() {
  await pageGuard("b2b");
  const [leads, counts] = await Promise.all([db.lead.findMany({ orderBy: { createdAt: "desc" }, take: 300 }), b2bCounts()]);
  return (
    <div className="grid gap-5">
      <h1 className="page-title">Business (B2B)</h1>
      <B2BTabs active="leads" counts={counts} />
      <ul className="grid gap-3">
        {leads.map((l) => (
          <li key={l.id} className={`card grid gap-2 p-4 text-sm ${l.status === "NEW" ? "border-l-4 border-l-grain-500" : ""}`}>
            <div className="flex flex-wrap justify-between gap-2">
              <span><b>{l.company}</b> · {TYPE_LABEL[l.type]} · {l.city}, {l.state}</span>
              <span className="text-xs text-ink-faint">{l.createdAt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</span>
            </div>
            <p>{l.name} · <span className="tnum">{l.phone}</span>{l.email ? ` · ${l.email}` : ""}</p>
            {l.message && <p className="text-ink-soft">{l.message}</p>}
            <form action={updateLead} className="flex items-center gap-2">
              <input type="hidden" name="id" value={l.id} />
              <label htmlFor={`ls-${l.id}`} className="sr-only">Status</label>
              <select id={`ls-${l.id}`} name="status" defaultValue={l.status} className="input w-auto py-1.5">{STATUSES.map((s) => <option key={s} value={s}>{s.charAt(0) + s.slice(1).toLowerCase()}</option>)}</select>
              <button className="btn-ghost py-1.5">Update</button>
            </form>
            <DeleteButton action={deleteLead} id={l.id} label="Delete enquiry" confirm={`Delete the enquiry from ${l.company} (${l.name})? This can't be undone.`} />
          </li>
        ))}
        {leads.length === 0 && <li className="card p-6 text-sm text-ink-soft">No enquiries yet. They arrive from the “For business” page.</li>}
      </ul>
    </div>
  );
}
