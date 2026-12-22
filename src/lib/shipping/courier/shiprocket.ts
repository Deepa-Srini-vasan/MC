import { CourierError, type CourierOrder, type ReturnPickupRequest, type CourierProvider, type NdrActionKind, type NdrActionOptions, type ShipmentCode, type TrackEvent } from "@/lib/shipping/courier/types";
import { parcelDimensionsCm, pickupAddress, shiprocketConfigured } from "@/lib/shipping/courier/config";

/**
 * Shiprocket REST client (https://apiv2.shiprocket.in/v1/external).
 * Written from the public API docs; every field marked TODO must be checked against the
 * current Shiprocket API reference before going live. Never called unless
 * SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD are set (an "API user" created in the Shiprocket panel).
 */
const BASE = (process.env.SHIPROCKET_BASE_URL || "https://apiv2.shiprocket.in").replace(/\/$/, "") + "/v1/external";
const TIMEOUT_MS = 20_000;
// Shiprocket tokens are valid for 10 days (240 hours); refresh after 9 to be safe.
const TOKEN_TTL_MS = 9 * 24 * 3600_000;

// Kept on globalThis so the token survives dev hot reloads. Never written to the database or logs.
const cache = globalThis as unknown as { __shiprocketToken?: { token: string; expiresAt: number } };

async function login(): Promise<string> {
  if (!shiprocketConfigured()) throw new CourierError("Shiprocket isn't set up. Add SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD to the server settings.");
  const res = await fetch(`${BASE}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.SHIPROCKET_EMAIL, password: process.env.SHIPROCKET_PASSWORD }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as { token?: string; message?: string };
  if (!res.ok || !data.token) throw new CourierError(`Shiprocket login failed${data.message ? `: ${data.message}` : ""}. Check the API user email and password.`);
  cache.__shiprocketToken = { token: data.token, expiresAt: Date.now() + TOKEN_TTL_MS };
  return data.token;
}

async function token() {
  const t = cache.__shiprocketToken;
  return t && t.expiresAt > Date.now() ? t.token : login();
}

type Json = Record<string, unknown>;

async function call<T = Json>(method: "GET" | "POST", path: string, body?: unknown, retried = false): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  if (res.status === 401 && !retried) {
    cache.__shiprocketToken = undefined;
    return call<T>(method, path, body, true);
  }
  const data = (await res.json().catch(() => ({}))) as Json;
  if (!res.ok) {
    const msg = typeof data.message === "string" ? data.message : `HTTP ${res.status}`;
    throw new CourierError(`Shiprocket: ${msg}`);
  }
  return data as T;
}

const r2 = (paise: number) => Math.round(paise) / 100;

/** "2024-05-01 14:30:00" (IST, no zone) → Date. */
export function parseShiprocketDate(s: unknown): Date | null {
  if (typeof s !== "string" || !s.trim()) return null;
  const m = s.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (m) return new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? "00"}+05:30`);
  // Webhook "current_timestamp" has been seen as "23 05 2023 11:43:52" (DD MM YYYY). TODO(verify).
  const d2 = s.trim().match(/^(\d{2})[ /-](\d{2})[ /-](\d{4})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (d2) return new Date(`${d2[3]}-${d2[2]}-${d2[1]}T${d2[4]}:${d2[5]}:${d2[6] ?? "00"}+05:30`);
  const d = new Date(s);
  return Number.isNaN(+d) ? null : d;
}

/**
 * Maps Shiprocket status text (shipment status / scan "sr-status-label" / activity) to our milestone.
 * TODO(verify): Shiprocket also sends numeric status ids (e.g. 7 Delivered, 9 RTO Initiated,
 * 10 RTO Delivered, 17 Out For Delivery, 18 In Transit, 21 Undelivered, 42 Picked Up). Text is matched
 * here because ids have changed between API versions; compare with the docs' status code table.
 */
export function normaliseShiprocketStatus(text: string): ShipmentCode | null {
  const t = text.toLowerCase();
  if (/\brto\b|return to origin|returned to origin/.test(t)) return /deliver|received/.test(t) ? "RTO_DELIVERED" : "RTO_INITIATED";
  if (/out for delivery/.test(t)) return "OUT_FOR_DELIVERY";
  if (/undeliver|\bndr\b|not available|door locked|refused|address (incomplete|incorrect)|delivery (failed|attempted)|unable to deliver|customer not reachable/.test(t)) return "NDR";
  if (/\bdelivered\b/.test(t)) return "DELIVERED";
  if (/picked up|pickup done|shipment picked/.test(t)) return "PICKED";
  if (/in transit|reached|shipped|dispatched|hub|connected|out for pickup|pickup scheduled|manifest/.test(t)) {
    return /out for pickup|pickup scheduled|manifest/.test(t) ? null : "IN_TRANSIT";
  }
  return null;
}

type Scan = { date?: string; status?: string; activity?: string; location?: string; "sr-status"?: string | number; "sr-status-label"?: string };

/** Turns Shiprocket scans (from tracking or a webhook push) into our events. */
export function scansToEvents(scans: Scan[]): TrackEvent[] {
  const out: TrackEvent[] = [];
  for (const s of scans) {
    const at = parseShiprocketDate(s.date);
    if (!at) continue;
    const label = String(s["sr-status-label"] ?? "").trim();
    const activity = String(s.activity ?? s.status ?? "").trim();
    const code = normaliseShiprocketStatus(label && label.toUpperCase() !== "NA" ? label : activity) ?? normaliseShiprocketStatus(activity);
    out.push({ code, status: (label && label.toUpperCase() !== "NA" ? label : activity || "Update").slice(0, 120), location: s.location?.slice(0, 120) || null, note: activity && activity !== label ? activity.slice(0, 300) : null, at });
  }
  return out.sort((a, b) => +a.at - +b.at);
}

export const shiprocketProvider: CourierProvider = {
  name: "SHIPROCKET",

  async createShipment(o: CourierOrder, courierId?: string | null) {
    const dims = parcelDimensionsCm();
    const [first, ...rest] = o.ship.name.trim().split(/\s+/);
    const cod = o.paymentMethod === "COD";
    const created = await call<{ order_id?: number; shipment_id?: number; status?: string; message?: string }>("POST", "/orders/create/adhoc", {
      order_id: o.number,
      order_date: new Date(+o.createdAt + 5.5 * 3600_000).toISOString().slice(0, 16).replace("T", " "),
      // TODO(verify): must match the "Pickup location" nickname set up in Shiprocket → Settings → Pickup addresses.
      pickup_location: process.env.SHIPROCKET_PICKUP_LOCATION || "Primary",
      billing_customer_name: first,
      billing_last_name: rest.join(" ") || "",
      billing_address: o.ship.line1,
      billing_address_2: o.ship.line2 ?? "",
      billing_city: o.ship.city,
      billing_pincode: o.ship.pincode,
      billing_state: o.ship.state,
      billing_country: "India",
      billing_email: o.ship.email || pickupAddress().email,
      billing_phone: o.ship.phone,
      shipping_is_billing: true,
      order_items: o.items.map((i) => ({ name: i.name.slice(0, 100), sku: i.sku, units: i.qty, selling_price: r2(i.unitPaise), hsn: i.hsn, tax: i.gstRatePct })),
      payment_method: cod ? "COD" : "Prepaid",
      shipping_charges: r2(o.shippingPaise),
      transaction_charges: r2(o.codFeePaise),
      total_discount: r2(o.discountPaise),
      // TODO(verify): Shiprocket collects sub_total on COD orders; confirm it should be the final payable amount.
      // Partial COD: codAmountPaise is already total − advance paid online (amountPaidPaise), so the courier
      // only collects the balance. TODO(verify): whether Shiprocket wants the advance sent as a discount
      // instead so sub_total still matches the item prices.
      sub_total: r2(cod ? o.codAmountPaise : o.totalPaise),
      length: dims.length,
      breadth: dims.breadth,
      height: dims.height,
      weight: Math.max(0.1, o.weightGrams / 1000),
    });
    if (!created.shipment_id) throw new CourierError(`Shiprocket didn't create the shipment${created.message ? `: ${created.message}` : ""}`);
    const shipmentId = String(created.shipment_id);

    // The courier chosen by our rules or by staff (src/lib/shipping/courierChoice.ts); else one pinned in env; else Shiprocket's recommendation.
    const pinned = courierId || process.env.SHIPROCKET_COURIER_ID || null;
    // TODO(verify): response shape { awb_assign_status, response: { data: { awb_code, courier_name } } }.
    const assigned = await call<{ awb_assign_status?: number; message?: string; response?: { data?: { awb_code?: string; courier_name?: string; awb_assign_error?: string } } }>(
      "POST",
      "/courier/assign/awb",
      { shipment_id: created.shipment_id, ...(pinned ? { courier_id: Number(pinned) } : {}) },
    );
    const data = assigned.response?.data;
    if (!data?.awb_code) {
      throw new CourierError(`Shiprocket created shipment ${shipmentId} but couldn't assign a courier${data?.awb_assign_error || assigned.message ? `: ${data?.awb_assign_error || assigned.message}` : ""}. Assign it in the Shiprocket panel, then enter the AWB by hand.`);
    }
    // Ask for pickup straight away. Failure here isn't fatal: pickup can be requested from the panel.
    // TODO(verify): endpoint /courier/generate/pickup with { shipment_id: [id] }.
    await call("POST", "/courier/generate/pickup", { shipment_id: [created.shipment_id] }).catch((e) => console.error("Shiprocket pickup request failed", e));
    return {
      provider: "SHIPROCKET" as const,
      shipmentId,
      awb: data.awb_code,
      courier: data.courier_name || "Shiprocket",
      // TODO(verify): public tracking page format.
      trackingUrl: `https://shiprocket.co/tracking/${encodeURIComponent(data.awb_code)}`,
    };
  },

  async courierOptions(o: CourierOrder) {
    // TODO(verify): GET /courier/serviceability/ → { data: { recommended_courier_company_id, available_courier_companies: [{ courier_company_id,
    // courier_name, rate | freight_charge, estimated_delivery_days, cod (0/1), rating }] } }. Rates are what Shiprocket charges you.
    const q = new URLSearchParams({
      pickup_postcode: pickupAddress().pincode,
      delivery_postcode: o.ship.pincode,
      weight: String(Math.max(0.1, o.weightGrams / 1000)),
      cod: o.paymentMethod === "COD" ? "1" : "0",
      declared_value: String(r2(o.totalPaise)),
    });
    type Co = { courier_company_id?: number; courier_name?: string; rate?: number | string; freight_charge?: number | string; estimated_delivery_days?: number | string; cod?: number; rating?: number | string };
    const res = await call<{ data?: { recommended_courier_company_id?: number; available_courier_companies?: Co[] } }>("GET", `/courier/serviceability/?${q.toString()}`);
    const rec = res.data?.recommended_courier_company_id;
    const num = (v: unknown) => (v === undefined || v === null || v === "" || Number.isNaN(Number(v)) ? null : Number(v));
    return (res.data?.available_courier_companies ?? [])
      .filter((c) => c.courier_company_id && c.courier_name)
      .map((c) => ({
        id: String(c.courier_company_id),
        name: String(c.courier_name),
        ratePaise: Math.round((num(c.rate) ?? num(c.freight_charge) ?? 0) * 100),
        etaDays: num(c.estimated_delivery_days),
        cod: c.cod === 1,
        rating: num(c.rating),
        recommended: c.courier_company_id === rec,
      }));
  },

  async track(awb: string) {
    // TODO(verify): response { tracking_data: { shipment_track_activities: [{ date, activity, location, "sr-status-label" }] } }.
    const res = await call<{ tracking_data?: { shipment_track_activities?: Scan[] | null; error?: string } }>("GET", `/courier/track/awb/${encodeURIComponent(awb)}`);
    const td = res.tracking_data;
    if (!td) throw new CourierError("Shiprocket returned no tracking data for this AWB");
    return scansToEvents(td.shipment_track_activities ?? []);
  },

  async ndrAction(awb: string, action: NdrActionKind, opts: NdrActionOptions = {}) {
    // TODO(verify): NDR action payload. Documented actions are "re-attempt" and "return"; re-attempt
    // also takes a deferred date and updated phone/address in some API versions.
    const body: Json = { action: action === "REATTEMPT" ? "re-attempt" : "return", comments: (opts.note || (action === "RTO" ? "Return to origin" : "Please re-attempt delivery")).slice(0, 200) };
    if (action === "REATTEMPT") {
      if (opts.date) body.deferred_date = new Date(+opts.date + 5.5 * 3600_000).toISOString().slice(0, 10);
      if (opts.phone) body.phone = opts.phone;
      if (opts.address) body.address1 = opts.address.slice(0, 200);
    }
    await call("POST", `/ndr/${encodeURIComponent(awb)}/action`, body);
  },

  async cancelShipment(awb: string) {
    await call("POST", "/orders/cancel/shipment/awbs", { awbs: [awb] });
  },

  async createReturnPickup(r: ReturnPickupRequest) {
    // TODO(verify): every field of /orders/create/return against the current Shiprocket API reference
    // (pickup_* is the customer, shipping_* is our warehouse; some accounts also need channel_id).
    const dims = parcelDimensionsCm();
    const wh = pickupAddress();
    const [first, ...rest] = r.from.name.trim().split(/\s+/);
    const created = await call<{ order_id?: number; shipment_id?: number; status?: string; message?: string }>("POST", "/orders/create/return", {
      order_id: r.returnNumber,
      order_date: new Date(+r.createdAt + 5.5 * 3600_000).toISOString().slice(0, 10),
      pickup_customer_name: first,
      pickup_last_name: rest.join(" ") || "",
      pickup_address: r.from.line1,
      pickup_address_2: r.from.line2 ?? "",
      pickup_city: r.from.city,
      pickup_state: r.from.state,
      pickup_country: "India",
      pickup_pincode: r.from.pincode,
      pickup_email: r.from.email || wh.email,
      pickup_phone: r.from.phone,
      shipping_customer_name: wh.name,
      shipping_last_name: "",
      shipping_address: wh.line1,
      shipping_address_2: "",
      shipping_city: wh.city,
      shipping_state: wh.state,
      shipping_country: "India",
      shipping_pincode: wh.pincode,
      shipping_email: wh.email,
      shipping_phone: wh.phone,
      order_items: r.items.map((i) => ({ name: i.name.slice(0, 100), sku: i.sku, units: i.qty, selling_price: r2(i.unitPaise), hsn: i.hsn })),
      payment_method: "PREPAID",
      sub_total: r2(r.totalPaise),
      length: dims.length,
      breadth: dims.breadth,
      height: dims.height,
      weight: Math.max(0.1, r.weightGrams / 1000),
    });
    if (!created.shipment_id) throw new CourierError(`Shiprocket didn't create the return pickup${created.message ? `: ${created.message}` : ""}`);
    const shipmentId = String(created.shipment_id);
    // TODO(verify): return AWBs are assigned with is_return: 1 on the same endpoint.
    const assigned = await call<{ message?: string; response?: { data?: { awb_code?: string; courier_name?: string; awb_assign_error?: string } } }>(
      "POST",
      "/courier/assign/awb",
      { shipment_id: created.shipment_id, is_return: 1 },
    );
    const data = assigned.response?.data;
    if (!data?.awb_code) {
      throw new CourierError(`Shiprocket created return ${shipmentId} but couldn't assign a courier${data?.awb_assign_error || assigned.message ? `: ${data?.awb_assign_error || assigned.message}` : ""}. Assign it in the Shiprocket panel, then enter the AWB by hand.`);
    }
    return {
      provider: "SHIPROCKET" as const,
      shipmentId,
      awb: data.awb_code,
      courier: data.courier_name || "Shiprocket",
      trackingUrl: `https://shiprocket.co/tracking/${encodeURIComponent(data.awb_code)}`,
    };
  },
};
