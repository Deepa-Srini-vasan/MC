import { db } from "@/lib/core/db";
import { pickupAddress } from "@/lib/shipping/courier/config";
import { CourierError, type CourierOrder, type CourierOption, type ReturnPickupRequest, type CourierProvider, type NdrActionKind, type NdrActionOptions, type TrackContext, type TrackEvent } from "@/lib/shipping/courier/types";

/**
 * Built-in fake courier for development (used when no Shiprocket keys are set).
 * Progress is simulated from the time since shipping, so the same AWB always tells the same story:
 *   +3h picked up → +10h in transit → +24h reached destination → +34h out for delivery → +38h delivered.
 * About 1 in 5 AWBs (by hash) fail the first attempt with "Customer not available" (NDR) and wait
 * for staff to choose re-attempt or return to origin.
 * TEST_COURIER_SPEED speeds the clock up (e.g. 60 → one simulated hour per real minute).
 * The fake courier's own state (NDR instructions, cancellations) is kept in the Setting table.
 */
const HOUR = 3600_000;
const speed = () => Math.max(1, Number(process.env.TEST_COURIER_SPEED) || 1);
const stateKey = (awb: string) => `testCourier:${awb}`;

type TestState = { cancelledAt?: string; actions: { kind: NdrActionKind; at: string; date?: string | null }[] };

async function readState(awb: string): Promise<TestState> {
  const row = await db.setting.findUnique({ where: { key: stateKey(awb) } });
  try {
    return row ? (JSON.parse(row.value) as TestState) : { actions: [] };
  } catch {
    return { actions: [] };
  }
}

async function writeState(awb: string, s: TestState) {
  const value = JSON.stringify(s);
  await db.setting.upsert({ where: { key: stateKey(awb) }, update: { value }, create: { key: stateKey(awb), value } });
}

/** FNV-1a hash, so the NDR choice is stable for an AWB. */
export function awbHash(awb: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < awb.length; i++) {
    h ^= awb.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}
export const testAwbFailsFirstAttempt = (awb: string) => awbHash(awb) % 5 === 0;

/** Pure simulation, exported for testing. */
export function simulateTestTracking(awb: string, shippedAt: Date, city: string, state: TestState, now = new Date()): TrackEvent[] {
  if (state.cancelledAt) return [];
  const h = HOUR / speed();
  const s = +shippedAt;
  const from = pickupAddress().city;
  const ev: TrackEvent[] = [
    { code: "PICKED", status: "Picked up", location: from, at: new Date(s + 3 * h) },
    { code: "IN_TRANSIT", status: "In transit", location: `${from} hub`, at: new Date(s + 10 * h) },
    { code: "IN_TRANSIT", status: "Reached destination hub", location: city, at: new Date(s + 24 * h) },
    { code: "OUT_FOR_DELIVERY", status: "Out for delivery", location: city, at: new Date(s + 34 * h) },
  ];
  if (!testAwbFailsFirstAttempt(awb)) {
    ev.push({ code: "DELIVERED", status: "Delivered", location: city, at: new Date(s + 38 * h) });
  } else {
    const ndrAt = s + 39 * h;
    ev.push({ code: "NDR", status: "Undelivered", location: city, note: "Customer not available", at: new Date(ndrAt) });
    // The first instruction given after the failed attempt decides what happens next.
    const action = state.actions.find((a) => +new Date(a.at) >= ndrAt - h);
    if (action) {
      const t = +new Date(action.at);
      if (action.kind === "REATTEMPT") {
        let ofd = t + 16 * h;
        // At real-time speed, honour the requested date (10 am IST that day).
        if (speed() === 1 && action.date) ofd = Math.max(ofd, +new Date(`${action.date}T10:00:00+05:30`));
        ev.push({ code: "OUT_FOR_DELIVERY", status: "Out for delivery (re-attempt)", location: city, at: new Date(ofd) });
        ev.push({ code: "DELIVERED", status: "Delivered", location: city, at: new Date(ofd + 4 * h) });
      } else {
        ev.push({ code: "RTO_INITIATED", status: "RTO initiated", location: city, note: "Return to origin requested by seller", at: new Date(t + 3 * h) });
        ev.push({ code: "IN_TRANSIT", status: "RTO in transit", location: `${from} hub`, at: new Date(t + 30 * h) });
        ev.push({ code: "RTO_DELIVERED", status: "RTO delivered", location: from, note: "Returned to seller", at: new Date(t + 48 * h) });
      }
    }
  }
  return ev.filter((e) => +e.at <= +now);
}

/**
 * Fake courier companies for development: prices grow with weight (per 500 g slab) and distance (first pincode
 * digit vs. ours); Test Economy doesn't take COD outside south India (pincodes starting 5–6). Deterministic,
 * so the choice rules can be tried and tested. Rates are what you would pay the courier.
 */
export function testCourierOptions(o: Pick<CourierOrder, "weightGrams" | "paymentMethod" | "ship">): CourierOption[] {
  const slabs = Math.max(1, Math.ceil(o.weightGrams / 500));
  const far = Math.abs(Number(o.ship.pincode[0] ?? 6) - 6); // 0 = Tamil Nadu / Kerala
  const south = /^[56]/.test(o.ship.pincode);
  const cod = o.paymentMethod === "COD";
  const all: CourierOption[] = [
    { id: "T-EXP", name: "Test Express", ratePaise: (6500 + 2500 * (slabs - 1)) + far * 800, etaDays: 2 + Math.ceil(far / 2), cod: true, rating: 4.4, recommended: false },
    { id: "T-SUR", name: "Test Surface", ratePaise: (4200 + 1800 * (slabs - 1)) + far * 600, etaDays: 4 + far, cod: true, rating: 3.9, recommended: true },
    { id: "T-ECO", name: "Test Economy", ratePaise: (3500 + 1500 * (slabs - 1)) + far * 500, etaDays: 5 + far, cod: south, rating: 3.2, recommended: false },
  ];
  // COD orders only see couriers that collect cash, as Shiprocket does.
  return cod ? all.filter((c) => c.cod) : all;
}

export const testProvider: CourierProvider = {
  name: "TEST",

  async createShipment(o: CourierOrder, courierId?: string | null) {
    if (!o.ship.pincode) throw new CourierError("The order has no delivery pincode");
    const chosen = courierId ? testCourierOptions(o).find((c) => c.id === courierId) : null;
    if (courierId && !chosen) throw new CourierError("That courier doesn't serve this pincode any more. Compare couriers again.");
    const awb = "TST" + o.number.replace(/\D/g, "").slice(-6) + String(Math.floor(Math.random() * 9000 + 1000));
    return { provider: "TEST" as const, shipmentId: `TS-${o.number}`, awb, courier: chosen?.name ?? "Test Courier", trackingUrl: null };
  },

  async courierOptions(o: CourierOrder) {
    if (!o.ship.pincode) throw new CourierError("The order has no delivery pincode");
    return testCourierOptions(o);
  },

  async track(awb: string, ctx: TrackContext = {}) {
    if (!ctx.shippedAt) return [];
    return simulateTestTracking(awb, ctx.shippedAt, ctx.city || "Destination", await readState(awb));
  },

  async ndrAction(awb: string, action: NdrActionKind, opts: NdrActionOptions = {}) {
    const s = await readState(awb);
    if (s.cancelledAt) throw new CourierError("This shipment was cancelled");
    s.actions.push({ kind: action, at: new Date().toISOString(), date: opts.date ? new Date(+opts.date + 5.5 * HOUR).toISOString().slice(0, 10) : null });
    await writeState(awb, s);
  },

  async cancelShipment(awb: string) {
    // The cancelled AWB is cleared from the order, so its simulated state can go too.
    await clearTestCourierState(awb);
  },

  async createReturnPickup(r: ReturnPickupRequest) {
    if (!r.from.pincode) throw new CourierError("The customer address has no pincode");
    const awb = "RTN" + r.returnNumber.replace(/\D/g, "").slice(-6) + String(Math.floor(Math.random() * 9000 + 1000));
    return { provider: "TEST" as const, shipmentId: `TR-${r.returnNumber}`, awb, courier: "Test Courier (reverse pickup)", trackingUrl: null };
  },
};

/** Removes the fake courier's stored state for an AWB (used by tests and when a shipment is cancelled). */
export async function clearTestCourierState(awb: string) {
  await db.setting.deleteMany({ where: { key: stateKey(awb) } });
}
