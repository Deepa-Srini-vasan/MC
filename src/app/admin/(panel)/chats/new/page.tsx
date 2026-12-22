import Link from "next/link";
import { pageGuard } from "../../guard";
import { createStaffTicket } from "../../../chatActions";
import { ActionForm } from "../../products/ActionForm";
import { TICKET_CATEGORIES, TICKET_PRIORITIES } from "@/lib/messaging/ticketRules";

export const metadata = { title: "Log a support request" };

/** A phone call, email or walk-in becomes a ticket (QA-168), assigned to whoever logs it. */
export default async function NewTicket() {
  await pageGuard("customers");
  return (
    <div className="grid max-w-2xl gap-5">
      <div>
        <Link href="/admin/chats" className="text-sm text-ink-soft hover:underline">← Support tickets</Link>
        <h1 className="page-title">Log a call or email</h1>
        <p className="text-sm text-ink-soft">For requests that didn&apos;t come through the store chat or WhatsApp, so everything is tracked in one list. With a mobile number, your replies also reach the customer on WhatsApp.</p>
      </div>
      <ActionForm action={createStaffTicket} className="card grid gap-3 p-5 sm:grid-cols-2">
        <div><label className="label" htmlFor="nt-via">Came in by</label>
          <select id="nt-via" name="via" className="input">{["Phone", "Email", "Walk-in", "Instagram", "Other"].map((v) => <option key={v}>{v}</option>)}</select></div>
        <div><label className="label" htmlFor="nt-pri">Priority</label>
          <select id="nt-pri" name="priority" defaultValue="NORMAL" className="input">{Object.entries(TICKET_PRIORITIES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div><label className="label" htmlFor="nt-name">Customer name</label><input id="nt-name" name="name" maxLength={80} className="input" /></div>
        <div><label className="label" htmlFor="nt-ph">Mobile (optional)</label><input id="nt-ph" name="phone" inputMode="numeric" className="input tnum" placeholder="98765 43210" /></div>
        <div className="sm:col-span-2"><label className="label" htmlFor="nt-cat">Category</label>
          <select id="nt-cat" name="category" className="input"><option value="">Guess from the message</option>{Object.entries(TICKET_CATEGORIES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div className="sm:col-span-2"><label className="label" htmlFor="nt-body">What they asked</label><textarea id="nt-body" name="body" rows={4} maxLength={1000} required className="input" placeholder="E.g. Order NFZ-100021 not delivered yet, wants an update." /></div>
        <button className="btn-primary justify-self-start">Create ticket</button>
      </ActionForm>
    </div>
  );
}
