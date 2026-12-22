import Link from "next/link";
import { db } from "@/lib/core/db";
import { getSettings } from "@/lib/core/settings";
import { checkPincode, etaDate } from "@/lib/shipping/shipping";
import { rupees } from "@/lib/core/money";
import { pageGuard } from "../guard";
import { directorySize, lookupPincode } from "@/lib/shipping/pincodeDirectory";
import { AddPrefixForm, BulkAddForm, EditPrefixRow } from "./ShippingForms";
import { DeleteRuleButton, ShippingRuleForm } from "./ShippingRuleForms";
import { entriesOf, listShippingRules, shippingRuleFor, shippingTerms } from "@/lib/shipping/shippingRules";

export const metadata = { title: "Shipping & pincodes" };

const ZONE_PILL: Record<string, string> = {
  LOCAL: "bg-leaf-100 text-leaf-800",
  REGIONAL: "bg-grain-100 text-grain-700",
  NATIONAL: "bg-sky-100 text-ink",
};

export default async function ShippingPage({ searchParams }: { searchParams: Promise<{ q?: string; zone?: string; pin?: string }> }) {
  await pageGuard("settings");
  const { q = "", zone = "", pin = "" } = await searchParams;
  const query = q.replace(/\D/g, "").slice(0, 3);
  const zoneFilter = ["LOCAL", "REGIONAL", "NATIONAL"].includes(zone) ? zone : "";

  const pinClean = pin.replace(/\D/g, "");
  const [rows, total, settings, check, matched, dir, place, rules, pinRule] = await Promise.all([
    db.serviceable.findMany({
      where: { ...(query ? { pincodePrefix: { startsWith: query } } : {}), ...(zoneFilter ? { zone: zoneFilter } : {}) },
      orderBy: { pincodePrefix: "asc" },
    }),
    db.serviceable.count(),
    getSettings(),
    pin ? checkPincode(pinClean) : null,
    /^[1-9]\d{5}$/.test(pinClean) ? db.serviceable.findUnique({ where: { pincodePrefix: pinClean.slice(0, 3) } }) : null,
    directorySize(),
    /^[1-9]\d{5}$/.test(pinClean) ? lookupPincode(pinClean) : null,
    listShippingRules(),
    /^[1-9]\d{5}$/.test(pinClean) ? shippingRuleFor(pinClean) : null,
  ]);
  const pinTerms = shippingTerms(pinRule, { feePaise: settings.shippingFeePaise, freeAbovePaise: settings.freeShippingAbovePaise });
  const pinValid = /^[1-9]\d{5}$/.test(pinClean);

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="page-title">Shipping & pincodes</h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-soft">
          Set delivery time and cash-on-delivery by the first 3 digits of a pincode. Pincodes not in this list are still delivered, as <b>national</b>, in 7 days, with COD allowed.
        </p>
        <p className="mt-2 max-w-2xl text-sm text-ink-soft">
          {dir.pincodes > 0
            ? <>Pincode directory: <b>{dir.pincodes.toLocaleString("en-IN")}</b> pincodes ({dir.offices.toLocaleString("en-IN")} post offices) loaded, so address forms fill in the city, state and area.</>
            : <>Pincode directory <b>not loaded</b>: address forms only guess the state (and the city for big metros). Load India Post&apos;s free directory from data.gov.in with <code>npm run pincodes:import -- file.csv</code> (see DEPLOY.md).</>}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Check a pincode */}
        <section className="card grid content-start gap-3 p-5" aria-labelledby="chk-h">
          <h2 id="chk-h" className="font-bold">Check a pincode</h2>
          <form className="flex gap-2">
            {q && <input type="hidden" name="q" value={q} />}
            {zoneFilter && <input type="hidden" name="zone" value={zoneFilter} />}
            <label htmlFor="pin" className="sr-only">Pincode</label>
            <input id="pin" name="pin" defaultValue={pin} className="input tnum max-w-[10rem]" inputMode="numeric" maxLength={6} placeholder="637211" />
            <button className="btn-ghost">Check</button>
          </form>
          {check && (
            <div className="rounded-lg bg-leaf-50 p-3 text-sm" role="status">
              {!pinValid ? (
                <p className="text-red-800">Enter a 6-digit Indian pincode (it can’t start with 0).</p>
              ) : (
                <>
                  <p className="font-semibold">Customers at {pinClean} see:</p>
                  <ul className="mt-1 list-inside list-disc">
                    <li>Delivery by <b>{check.etaDays ? etaDate(check.etaDays) : "—"}</b> ({check.etaDays} day{check.etaDays === 1 ? "" : "s"})</li>
                    <li>Cash on delivery: <b>{check.codAllowed ? "available" : "not available, prepaid only"}</b></li>
                    <li>Delivery fee: <b>{rupees(pinTerms.feePaise)}</b>, free from <b>{rupees(pinTerms.freeAbovePaise)}</b>{pinTerms.ruleName ? <> (rule “{pinTerms.ruleName}”{place?.state ? `; state rules use ${place.state}${place.source === "guess" ? ", guessed" : ""} unless the address says otherwise` : ""})</> : " (usual fees)"}</li>
                    <li>Zone: {check.zone?.toLowerCase()}</li>
                    {place && place.source !== "none" && (
                      <li>Address pre-fill: <b>{[place.city, place.district && place.district !== place.city ? `${place.district} district` : null, place.state].filter(Boolean).join(", ")}</b>{place.source === "guess" ? " (best guess from the first digits)" : `, ${place.areas.length} area${place.areas.length === 1 ? "" : "s"} suggested`}</li>
                    )}
                  </ul>
                  <p className="mt-2 text-xs text-ink-soft">
                    {matched ? <>Matched rule <b className="tnum">{matched.pincodePrefix}</b> in the list below.</> : <>No rule for <b className="tnum">{pinClean.slice(0, 3)}</b>, so the national default applies.</>}
                  </p>
                </>
              )}
            </div>
          )}
        </section>

        {/* Shipping fee summary */}
        <section className="card grid content-start gap-2 p-5 text-sm" aria-labelledby="fees-h">
          <h2 id="fees-h" className="font-bold">Shipping fees</h2>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
            <dt>Shipping fee</dt><dd className="tnum text-right">{rupees(settings.shippingFeePaise)}</dd>
            <dt>Free shipping at or above</dt><dd className="tnum text-right">{rupees(settings.freeShippingAbovePaise)}</dd>
            <dt>COD fee</dt><dd className="tnum text-right">{rupees(settings.codFeePaise)}</dd>
            <dt>COD offered up to</dt><dd className="tnum text-right">{rupees(settings.codMaxOrderPaise)}</dd>
          </dl>
          <p className="text-xs text-ink-soft">These apply everywhere except the places in “Delivery fees by location” below. <Link href="/admin/settings" className="font-semibold text-leaf-700 underline">Change fees in Settings</Link></p>
        </section>
      </div>

      <section className="grid gap-3" aria-labelledby="rules-h">
        <div>
          <h2 id="rules-h" className="text-lg font-bold">Delivery fees by location</h2>
          <p className="max-w-3xl text-sm text-ink-soft">
            Charge a different courier fee, free-delivery value or no cash on delivery for some pincodes or states, e.g. the North-east or islands.
            The most specific rule wins (a longer pincode match, then any pincode rule, then a state). Loyalty tiers still lower the free-delivery value, and local deliveries keep their own fee.
            A change applies to carts and new orders, not to orders already placed.
          </p>
        </div>
        {rules.length > 0 && (
          <div className="card divide-y divide-line">
            {rules.map((r) => {
              const list = entriesOf(r);
              return (
                <details key={r.id} className="group p-4">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3">
                    <span>
                      <b>{r.name}</b>{!r.active && <span className="ml-2 text-xs font-semibold uppercase text-ink-faint">Paused</span>}
                      <span className="block text-xs text-ink-soft">
                        {r.kind === "PINCODE" ? "Pincodes" : "States"}: {list.slice(0, 8).join(", ")}{list.length > 8 ? ` and ${list.length - 8} more` : ""}
                      </span>
                    </span>
                    <span className="tnum text-sm">
                      {rupees(r.feePaise)} · free {r.freeAbovePaise === null ? `from ${rupees(settings.freeShippingAbovePaise)} (usual)` : r.freeAbovePaise === 0 ? "always" : `from ${rupees(r.freeAbovePaise)}`}
                      {r.codOff && <span className="ml-2 font-semibold text-red-700">No COD</span>}
                      {r.noDelivery && <span className="ml-2 font-semibold text-red-700">No delivery</span>}
                      <span className="ml-3 text-leaf-700 underline group-open:hidden">Edit</span>
                    </span>
                  </summary>
                  <div className="mt-4 grid gap-3 border-t border-line pt-4">
                    <ShippingRuleForm rule={r} defaultFeePaise={settings.shippingFeePaise} />
                    <div className="justify-self-end"><DeleteRuleButton id={r.id} name={r.name} /></div>
                  </div>
                </details>
              );
            })}
          </div>
        )}
        <details className="card p-5" open={rules.length === 0}>
          <summary className="cursor-pointer font-bold">Add a rule</summary>
          <div className="mt-4"><ShippingRuleForm defaultFeePaise={settings.shippingFeePaise} /></div>
        </details>
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <AddPrefixForm />
        <BulkAddForm />
      </div>

      <section className="grid gap-3" aria-labelledby="list-h">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="list-h" className="text-lg font-bold">Pincode areas <span className="text-sm font-normal text-ink-soft">({rows.length}{rows.length !== total ? ` of ${total}` : ""})</span></h2>
          <form className="flex flex-wrap gap-2">
            {pin && <input type="hidden" name="pin" value={pin} />}
            <label htmlFor="sq" className="sr-only">Search by first digits</label>
            <input id="sq" name="q" defaultValue={q} className="input tnum w-36" inputMode="numeric" maxLength={3} placeholder="Starts with…" />
            <label htmlFor="sz" className="sr-only">Zone</label>
            <select id="sz" name="zone" defaultValue={zoneFilter} className="input w-36">
              <option value="">All zones</option>
              <option value="LOCAL">Local</option>
              <option value="REGIONAL">Regional</option>
              <option value="NATIONAL">National</option>
            </select>
            <button className="btn-ghost">Filter</button>
            {(q || zoneFilter) && <Link href="/admin/shipping" className="btn-ghost">Clear</Link>}
          </form>
        </div>
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
              <tr><th className="px-4 py-3">Pincodes</th><th>Zone</th><th>Delivery</th><th>COD</th><th className="px-4"><span className="sr-only">Actions</span></th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.pincodePrefix} className="align-top">
                  <td className="px-4 py-3 font-mono font-semibold">{r.pincodePrefix}xxx</td>
                  <td className="py-3"><span className={`pill ${ZONE_PILL[r.zone] ?? "bg-line text-ink"}`}>{r.zone.toLowerCase()}</span></td>
                  <td className="tnum py-3">{r.etaDays} day{r.etaDays === 1 ? "" : "s"}</td>
                  <td className="py-3">{r.codAllowed ? "Yes" : <span className="font-semibold text-red-700">Prepaid only</span>}</td>
                  <td className="px-4 py-3"><EditPrefixRow row={r} /></td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-8 text-center text-ink-soft">{total ? "No areas match this filter." : "No pincode areas yet. Every pincode uses the national default."}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
