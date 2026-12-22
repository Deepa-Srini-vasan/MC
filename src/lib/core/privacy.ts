import crypto from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { notify } from "@/lib/messaging/notify";
import { getSettings } from "@/lib/core/settings";
import { walletBalance, WALLET_TYPE_LABEL } from "@/lib/payments/wallet";
import { pointsBalance } from "@/lib/marketing/loyalty";
import { deleteImage } from "@/lib/content/uploads";
import { siteUrl } from "@/lib/core/site";
import {
  checkPublicRequest, PUBLIC_REQUESTS_PER_DAY, type PublicRequestError, type PublicRequestInput,
  ANONYMISED_SUBSCRIPTION_FIELDS, ACTIVE_REQUEST_STATUSES, anonymisedOrderFields, anonymisedUserFields, blockText, deletedPhone,
  deletionBlocks, deletionDate, requestDueDate, requestNumber, type DataRequestType, type DeletionBlock, type DeletionFacts,
} from "@/lib/core/privacyRules";

/**
 * Privacy rights under India's DPDP Act 2023: data download, correction and grievance requests,
 * account deletion (anonymisation after a grace period) and marketing consent records.
 * Pure rules are in ./privacyRules.ts. Customer page: /account/privacy; staff queue:
 * Admin → Customers → Privacy requests; daily job: POST /api/cron/data-requests.
 */

type Tx = Prisma.TransactionClient | typeof db;

/* ---------------- Requests ---------------- */

async function uniqueNumber(tx: Tx) {
  for (let i = 0; i < 5; i++) {
    const n = requestNumber(crypto.randomBytes(6));
    if (!(await tx.dataRequest.findUnique({ where: { number: n }, select: { id: true } }))) return n;
  }
  throw new Error("Could not create a request number");
}

export async function createDataRequest(
  input: {
    type: DataRequestType; source: "CUSTOMER" | "PUBLIC" | "STAFF"; userId?: string | null;
    name?: string | null; phone?: string | null; email?: string | null; message?: string | null;
    status?: "OPEN" | "SCHEDULED" | "DONE"; scheduledFor?: Date | null; walletWaivedPaise?: number; handledBy?: string | null; resolution?: string | null;
    /** Pass when calling inside a transaction (settings are read outside it). */
    responseDays?: number;
  },
  tx: Tx = db,
) {
  const responseDays = input.responseDays ?? (await getSettings()).privacyResponseDays;
  const now = new Date();
  return tx.dataRequest.create({
    data: {
      number: await uniqueNumber(tx),
      type: input.type, source: input.source, userId: input.userId ?? null,
      name: input.name ?? null, phone: input.phone ?? null, email: input.email ?? null, message: input.message?.slice(0, 2000) ?? null,
      status: input.status ?? "OPEN", scheduledFor: input.scheduledFor ?? null, walletWaivedPaise: input.walletWaivedPaise ?? 0,
      dueAt: requestDueDate(now, responseDays), handledBy: input.handledBy ?? null, resolution: input.resolution ?? null,
      closedAt: input.status === "DONE" ? now : null,
    },
  });
}

/** Messages the person behind a request: the account's phone, else the phone/email typed on the public form. */
export async function notifyRequester(r: { userId: string | null; phone: string | null; email: string | null }, key: string, text: string) {
  const user = r.userId ? await db.user.findUnique({ where: { id: r.userId }, select: { phone: true, deletedAt: true } }) : null;
  const phone = user && !user.deletedAt ? user.phone : r.phone;
  if (phone && /^[6-9]\d{9}$/.test(phone)) await notify("WHATSAPP", phone, key, text);
  else if (r.email) await notify("EMAIL", r.email, key, text);
}

/**
 * Staff close a request: DONE (not for deletions, which close by deleting) or REJECTED (a reason is
 * required). The message is sent to the person. Returns an error text, or the updated request.
 */
export async function closeDataRequest(id: string, op: "done" | "reject", message: string, staffPhone: string) {
  const r = await db.dataRequest.findUnique({ where: { id } });
  if (!r) return { error: "Request not found" } as const;
  const text = message.trim().slice(0, 600);
  if (!["OPEN", "SCHEDULED"].includes(r.status)) return { error: "This request is already closed" } as const;
  if (op === "reject" && text.length < 5) return { error: "Give the reason for rejecting; it is sent to the customer" } as const;
  if (r.type === "DELETION" && op === "done") return { error: "Deletion requests are closed by deleting the account (customer page → Delete account now)" } as const;
  const done = await db.dataRequest.updateMany({
    where: { id, status: { in: ["OPEN", "SCHEDULED"] } },
    data: { status: op === "done" ? "DONE" : "REJECTED", resolution: text || null, closedAt: new Date(), handledBy: staffPhone },
  });
  if (!done.count) return { error: "This request is already closed" } as const;
  if (text || op === "reject") {
    await notifyRequester(r, "privacy_request_update", `Your Nutri Foodzee privacy request ${r.number} is ${op === "done" ? "complete" : "declined"}. ${text}`.trim());
  }
  return { request: r, message: text } as const;
}

/**
 * Public form (no account): validates, applies the per-contact and overall daily limits, links the
 * request to a customer when the phone matches (staff still check who is asking), and confirms by message.
 * `bot` = the honeypot was filled: nothing is stored.
 */
type PublicSubmitResult = { bot: true } | { error: PublicRequestError | "busy" } | { request: Awaited<ReturnType<typeof createDataRequest>> };
export async function submitPublicRequest(input: PublicRequestInput, normalise: (s: string) => string | null): Promise<PublicSubmitResult> {
  const v = checkPublicRequest(input, normalise);
  if (!v.ok) return "bot" in v ? ({ bot: true } as const) : ({ error: v.error } as const);
  const since = new Date(Date.now() - 86_400_000);
  const contact = [...(v.phone ? [{ phone: v.phone }] : []), ...(v.email ? [{ email: v.email }] : [])];
  const [same, all] = await Promise.all([
    db.dataRequest.count({ where: { source: "PUBLIC", createdAt: { gte: since }, OR: contact } }),
    db.dataRequest.count({ where: { source: "PUBLIC", createdAt: { gte: since } } }),
  ]);
  if (same >= PUBLIC_REQUESTS_PER_DAY || all >= 200) return { error: "busy" } as const;
  const user = v.phone ? await db.user.findFirst({ where: { phone: v.phone, role: "CUSTOMER", deletedAt: null }, select: { id: true } }) : null;
  const r = await createDataRequest({ type: v.type, source: "PUBLIC", userId: user?.id ?? null, name: v.name, phone: v.phone, email: v.email, message: v.message });
  const due = r.dueAt.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
  await notifyRequester({ userId: null, phone: v.phone, email: v.email }, "privacy_request_received", `We've received your privacy request ${r.number}. We'll reply by ${due}.`);
  return { request: r } as const;
}

/* ---------------- Deletion eligibility ---------------- */

export async function deletionFacts(userId: string, tx: Tx = db) {
  const user = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    select: { id: true, role: true, deletedAt: true, phone: true, business: { select: { id: true } }, membership: { select: { id: true } } },
  });
  const [orders, returns, subscriptions, wallet, points, giftCards] = await Promise.all([
    tx.order.findMany({ where: { userId }, select: { number: true, status: true, paymentStatus: true, channel: true, totalPaise: true, amountPaidPaise: true, createdAt: true } }),
    tx.returnRequest.findMany({ where: { userId }, select: { number: true, status: true } }),
    tx.subscription.findMany({ where: { userId }, select: { id: true, status: true } }),
    walletBalance(userId, tx),
    pointsBalance(userId, tx),
    // Gift cards sent to this number and not redeemed yet: the code keeps working after deletion (shown, not a block)
    tx.giftCard.findMany({ where: { recipientPhone: user.phone, status: "ACTIVE" }, select: { amountPaise: true, last4: true, expiresAt: true } }),
  ]);
  const facts: DeletionFacts = {
    role: user.role, deletedAt: user.deletedAt, orders, returns, subscriptions,
    isBusinessOwner: !!user.business, isBusinessMember: !!user.membership, walletPaise: wallet,
  };
  return { facts, pointsBalance: points, giftCards };
}

export async function checkDeletion(userId: string, walletWaivedPaise = 0, now = new Date()) {
  const info = await deletionFacts(userId);
  return { ...info, blocks: deletionBlocks(info.facts, { now, walletWaivedPaise }) };
}

export const pendingDeletion = (userId: string) =>
  db.dataRequest.findFirst({ where: { userId, type: "DELETION", status: "SCHEDULED" }, orderBy: { createdAt: "desc" } });

/**
 * Starts the grace period. Returns the blocks instead when the account can't be deleted yet.
 * `walletWaivedPaise` is the balance the customer agreed to give up (0 if they didn't tick it).
 */
export async function scheduleDeletion(userId: string, opts: { walletWaivedPaise: number; source: "CUSTOMER" | "STAFF"; actor: string; now?: Date }) {
  const now = opts.now ?? new Date();
  const existing = await pendingDeletion(userId);
  if (existing) return { ok: true as const, request: existing, already: true };
  const { blocks, facts } = await checkDeletion(userId, opts.walletWaivedPaise, now);
  if (blocks.length) return { ok: false as const, blocks };
  const s = await getSettings();
  const when = deletionDate(now, s.deletionGraceDays);
  const request = await createDataRequest({
    type: "DELETION", source: opts.source, userId, status: "SCHEDULED", scheduledFor: when,
    walletWaivedPaise: facts.walletPaise > 0 ? opts.walletWaivedPaise : 0, handledBy: opts.actor,
  });
  const day = when.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
  await notifyRequester(request, "privacy_deletion_scheduled",
    `Your Nutri Foodzee account will be deleted on ${day} (request ${request.number}). Changed your mind? Log in at ${siteUrl()}/account/privacy before then and tap "Keep my account".`);
  return { ok: true as const, request, already: false };
}

export async function cancelDeletion(userId: string, actor: string) {
  const r = await pendingDeletion(userId);
  if (!r) return null;
  const done = await db.dataRequest.updateMany({ where: { id: r.id, status: "SCHEDULED" }, data: { status: "CANCELLED", closedAt: new Date(), handledBy: actor } });
  if (!done.count) return null;
  await notifyRequester(r, "privacy_deletion_cancelled", `Your Nutri Foodzee account will not be deleted (request ${r.number} cancelled). Nothing has changed.`);
  return r;
}

/* ---------------- Deletion (anonymisation) ---------------- */

export type DeletionResult = { ok: true; number: string | null } | { ok: false; blocks: DeletionBlock[] };

/**
 * Anonymises the account. Orders, invoices, credit notes and money ledgers stay (GST record keeping),
 * but every personal field on the account is blanked, the phone becomes "deleted:<random>" so the
 * number can sign up again, and nothing can message or market to it. Checks run again inside the
 * transaction. See DELETION_PLAN in ./privacyRules.ts for the customer-facing summary.
 */
export async function executeDeletion(userId: string, opts: { actor: string; requestId?: string | null; walletWaivedPaise?: number; now?: Date }): Promise<DeletionResult> {
  const now = opts.now ?? new Date();
  const request = opts.requestId ? await db.dataRequest.findUnique({ where: { id: opts.requestId } }) : null;
  const waived = opts.walletWaivedPaise ?? request?.walletWaivedPaise ?? 0;
  const files: string[] = [];
  let oldPhone = "";
  const { privacyResponseDays } = await getSettings();

  const result = await db.$transaction(async (tx) => {
    const { facts, pointsBalance: points } = await deletionFacts(userId, tx);
    const blocks = deletionBlocks(facts, { now, walletWaivedPaise: waived });
    if (blocks.length) return { ok: false as const, blocks };
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { phone: true, avatarFile: true } });
    oldPhone = user.phone;
    if (user.avatarFile) files.push(user.avatarFile);
    const ref = request?.number ?? "staff";

    // Money and points: the balance the customer gave up is debited (recorded, never silently dropped); points are cancelled.
    if (facts.walletPaise > 0) {
      await tx.walletEntry.create({ data: { userId, amountPaise: -facts.walletPaise, type: "ADJUST", note: `Given up by the customer when deleting their account (${ref})`, createdBy: opts.actor } });
    }
    if (points > 0) await tx.loyaltyEntry.create({ data: { userId, points: -points, type: "ADJUST", note: "Cancelled: account deleted" } });

    // Things that only exist for the customer's convenience: removed.
    await tx.address.deleteMany({ where: { userId } });
    await tx.wishlistItem.deleteMany({ where: { userId } });
    await tx.cartSnapshot.deleteMany({ where: { userId } });
    await tx.stockAlert.deleteMany({ where: { OR: [{ userId }, { phone: user.phone }] } });
    await tx.consentEvent.deleteMany({ where: { userId } });
    await tx.otpCode.deleteMany({ where: { phone: user.phone } });
    // Store chats (messages go with them).
    await tx.chatThread.deleteMany({ where: { OR: [{ userId }, { phone: user.phone }] } });

    // Reviews keep their text and rating (other shoppers rely on them) but lose photos; the author shows as "Customer".
    const reviewPhotos = await tx.reviewPhoto.findMany({ where: { review: { userId } }, select: { fileName: true } });
    files.push(...reviewPhotos.map((p) => p.fileName));
    await tx.reviewPhoto.deleteMany({ where: { review: { userId } } });
    await tx.productQuestion.updateMany({ where: { userId }, data: { userId: null, askerName: null } });

    // Returns stay (linked to credit notes) without the UPI id, note and photos.
    const returnPhotos = await tx.returnPhoto.findMany({ where: { request: { userId } }, select: { fileName: true } });
    files.push(...returnPhotos.map((p) => p.fileName));
    await tx.returnPhoto.deleteMany({ where: { request: { userId } } });
    await tx.returnRequest.updateMany({ where: { userId }, data: { refundUpi: null, note: null } });

    // Orders and invoices stay as issued; marked so nothing contacts them again.
    await tx.order.updateMany({ where: { userId }, data: anonymisedOrderFields(now) });
    await tx.subscription.updateMany({ where: { userId }, data: ANONYMISED_SUBSCRIPTION_FIELDS });
    await tx.campaignRecipient.updateMany({ where: { userId }, data: { phone: "" } });
    // Message log: entries addressed to the login number keep type, date and status only.
    await tx.notification.updateMany({ where: { to: user.phone }, data: { to: "deleted", body: "[removed: account deleted]" } });
    await tx.dataRequest.updateMany({ where: { userId }, data: { name: null, phone: null, email: null, message: null } });

    await tx.user.update({ where: { id: userId }, data: anonymisedUserFields(deletedPhone(crypto.randomBytes(8).toString("hex")), now) });

    let number: string | null = null;
    if (request) {
      await tx.dataRequest.update({ where: { id: request.id }, data: { status: "DONE", closedAt: now, handledBy: opts.actor } });
      number = request.number;
    } else {
      const r = await createDataRequest({ type: "DELETION", source: "STAFF", userId, status: "DONE", handledBy: opts.actor, walletWaivedPaise: facts.walletPaise, responseDays: privacyResponseDays }, tx);
      number = r.number;
    }
    return { ok: true as const, number };
  });

  if (result.ok) {
    for (const f of files) await deleteImage(f).catch(() => {});
    if (/^[6-9]\d{9}$/.test(oldPhone)) {
      await notify("WHATSAPP", oldPhone, "privacy_deletion_done",
        `Your Nutri Foodzee account has been deleted${result.number ? ` (request ${result.number})` : ""}. Order invoices are kept as the law requires. You're welcome back any time with a new account.`);
    }
  }
  return result;
}

/**
 * Daily job: deletes accounts whose grace period is over. If something new blocks a deletion (an
 * order placed during the grace period, a refund credited to the wallet), the request goes back to
 * OPEN with the reason for staff instead.
 */
export async function runDueDeletions(now = new Date()) {
  const due = await db.dataRequest.findMany({ where: { type: "DELETION", status: "SCHEDULED", scheduledFor: { lte: now }, userId: { not: null } }, take: 100 });
  let deleted = 0, paused = 0;
  for (const r of due) {
    const res = await executeDeletion(r.userId!, { actor: "system", requestId: r.id, now });
    if (res.ok) deleted++;
    else {
      paused++;
      await db.dataRequest.update({
        where: { id: r.id },
        data: { status: "OPEN", staffNote: [r.staffNote, `${now.toISOString().slice(0, 10)}: automatic deletion paused: ${res.blocks.map(blockText).join("; ")}`].filter(Boolean).join("\n").slice(0, 2000) },
      });
    }
  }
  return { due: due.length, deleted, paused };
}

/* ---------------- Marketing consent ---------------- */

export type ConsentSource = "PROFILE" | "DASHBOARD" | "PRIVACY_PAGE" | "UNSUBSCRIBE_LINK" | "STAFF" | "LOGIN";

/** Turns WhatsApp offers and reminders on/off and records the change (only when it actually changes). */
export async function setMarketingConsent(userId: string, granted: boolean, source: ConsentSource) {
  const u = await db.user.findUnique({ where: { id: userId }, select: { marketingOptOut: true, deletedAt: true } });
  if (!u || u.deletedAt) return;
  if (u.marketingOptOut === !granted) return;
  await db.$transaction([
    db.user.update({ where: { id: userId }, data: { marketingOptOut: !granted } }),
    db.consentEvent.create({ data: { userId, purpose: "MARKETING_WHATSAPP", granted, source } }),
  ]);
}

/* ---------------- Data download ---------------- */

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const csvList = (s: string) => s.split(",").filter(Boolean);

/**
 * Everything held about the customer, for "Download my data". Leaves out other people's data,
 * secrets (OTP hashes, cart-recovery and gift card codes) and staff-only notes (see `notIncluded`).
 */
export async function buildExport(userId: string, now = new Date()) {
  const u = await db.user.findUniqueOrThrow({
    where: { id: userId },
    include: {
      addresses: { orderBy: { isDefault: "desc" } },
      business: { select: { businessName: true, status: true } },
      membership: { select: { role: true, business: { select: { businessName: true } } } },
      referredBy: { select: { id: true } },
    },
  });
  const [orders, returns, wallet, walletBal, points, pointsBal, bought, redeemed, subs, reviews, questions, wishlist, alerts, cart, messages, consent, requests, chats] = await Promise.all([
    db.order.findMany({
      where: { userId }, orderBy: { createdAt: "desc" },
      include: { items: { select: { productName: true, variantLabel: true, sku: true, qty: true, unitPaise: true, linePaise: true, gstRatePct: true, isFreeGift: true } }, creditNotes: { select: { number: true, totalPaise: true, reason: true, createdAt: true } } },
    }),
    db.returnRequest.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, include: { order: { select: { number: true } }, _count: { select: { photos: true } } } }),
    db.walletEntry.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
    walletBalance(userId),
    db.loyaltyEntry.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
    pointsBalance(userId),
    db.giftCard.findMany({ where: { buyerId: userId, status: { not: "PENDING_PAYMENT" } }, orderBy: { createdAt: "desc" } }),
    db.giftCard.findMany({ where: { redeemedById: userId }, orderBy: { redeemedAt: "desc" } }),
    db.subscription.findMany({ where: { userId }, include: { items: { include: { variant: { select: { label: true, product: { select: { name: true } } } } } } } }),
    db.review.findMany({ where: { userId }, include: { product: { select: { name: true } }, _count: { select: { photos: true } } } }),
    db.productQuestion.findMany({ where: { userId }, include: { product: { select: { name: true } } } }),
    db.wishlistItem.findMany({ where: { userId }, include: { product: { select: { name: true } } } }),
    db.stockAlert.findMany({ where: { OR: [{ userId }, { phone: u.phone }] }, include: { variant: { select: { label: true, product: { select: { name: true } } } } } }),
    db.cartSnapshot.findUnique({ where: { userId } }),
    // Login number and email only: an alternate number may be another customer's own login, so its log isn't included.
    db.notification.findMany({ where: { to: { in: [u.phone, ...(u.email ? [u.email] : [])] } }, orderBy: { createdAt: "desc" }, select: { createdAt: true, channel: true, template: true, status: true, to: true } }),
    db.consentEvent.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
    db.dataRequest.findMany({ where: { userId }, orderBy: { createdAt: "desc" } }),
    db.chatThread.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, include: { messages: { orderBy: { createdAt: "asc" } } } }),
  ]);

  const cartLines: { variantId: string; qty: number }[] = cart ? (() => { try { return JSON.parse(cart.lines); } catch { return []; } })() : [];
  const cartVariants = cartLines.length ? await db.variant.findMany({ where: { id: { in: cartLines.map((l) => l.variantId) } }, select: { id: true, label: true, product: { select: { name: true } } } }) : [];
  const variantOf = new Map(cartVariants.map((v) => [v.id, v]));
  const money = (p: number) => ({ paise: p, rupees: p / 100 });

  return {
    about: "Personal data held about you by MM Nutri Foodzee Pvt Ltd, downloaded from your account. Amounts are in Indian rupees (and paise). Times are UTC.",
    exportedAt: now.toISOString(),
    profile: {
      name: u.name, mobile: u.phone, email: u.email, alternateMobile: u.altPhone,
      birthday: u.birthday ? new Date(u.birthday.getTime() + 330 * 60_000).toISOString().slice(0, 10) : null,
      gender: u.gender, messageLanguage: u.language, foodPreferences: csvList(u.dietPrefs), childrenAgeGroups: csvList(u.kidsAges),
      joinedAt: iso(u.createdAt), loyaltyTier: u.loyaltyTier, referralCode: u.referralCode, joinedWithReferral: !!u.referredBy,
      whatsappOffersAndReminders: u.marketingOptOut ? "off" : "on",
      cashOnDelivery: u.codDisabled ? "turned off for this account" : "available",
      businessAccount: u.business ? { role: "owner", name: u.business.businessName, status: u.business.status } : u.membership ? { role: u.membership.role.toLowerCase(), name: u.membership.business.businessName } : null,
    },
    addresses: u.addresses.map((a) => ({ name: a.name, phone: a.phone, line1: a.line1, line2: a.line2, city: a.city, state: a.state, pincode: a.pincode, default: a.isDefault })),
    orders: orders.map((o) => ({
      number: o.number, invoiceNumber: ["PENDING_PAYMENT", "CANCELLED"].includes(o.status) && o.paymentStatus !== "PAID" ? null : o.number,
      placedAt: iso(o.createdAt), status: o.status, paymentMethod: o.paymentMethod, paymentStatus: o.paymentStatus, channel: o.channel,
      items: o.items.map((i) => ({ product: i.productName, pack: i.variantLabel, sku: i.sku, qty: i.qty, unit: money(i.unitPaise), line: money(i.linePaise), gstRatePct: i.gstRatePct, freeGift: i.isFreeGift })),
      subtotal: money(o.subtotalPaise), discount: money(o.discountPaise), shipping: money(o.shippingPaise), codFee: money(o.codFeePaise), giftWrap: money(o.giftWrapPaise),
      walletUsed: money(o.walletPaise), pointsUsed: o.pointsRedeemed, total: money(o.totalPaise), gstIncluded: money(o.taxPaise), refunded: money(o.refundedPaise),
      coupon: o.couponCode, gstin: o.gstin, poNumber: o.poNumber,
      deliverTo: { name: o.shipName, phone: o.shipPhone, line1: o.shipLine1, line2: o.shipLine2, city: o.shipCity, state: o.shipState, pincode: o.shipPincode },
      delivery: { mode: o.deliveryMode, courier: o.courier, awb: o.awb, shippedAt: iso(o.shippedAt), deliveredAt: iso(o.deliveredAt), slotDate: o.slotDate },
      gift: o.giftMessage || o.giftFrom ? { message: o.giftMessage, from: o.giftFrom } : null,
      cancellation: o.cancelledBy ? { by: o.cancelledBy, reason: o.cancelReason, note: o.cancelNote, refundTo: o.cancelRefundTo } : null,
      // Automated cash-on-delivery check at checkout (0 = low risk, 100 = high). The internal rule codes behind it are not included.
      codCheckScore: o.riskScore,
      cameFrom: o.utmSource ? { source: o.utmSource, medium: o.utmMedium, campaign: o.utmCampaign } : null,
      creditNotes: o.creditNotes.map((c) => ({ number: c.number, reason: c.reason, total: money(c.totalPaise), issuedAt: iso(c.createdAt) })),
    })),
    returns: returns.map((r) => ({ number: r.number, order: r.order.number, type: r.type, reason: r.reason, note: r.note, status: r.status, resolution: r.resolution, refund: money(r.refundPaise), refundUpi: r.refundUpi, photos: r._count.photos, requestedAt: iso(r.createdAt) })),
    wallet: {
      balance: money(walletBal),
      ledger: wallet.map((w) => ({ at: iso(w.createdAt), type: WALLET_TYPE_LABEL[w.type] ?? w.type, amount: money(w.amountPaise), note: w.note })),
    },
    clubPoints: {
      balance: pointsBal,
      ledger: points.map((p) => ({ at: iso(p.createdAt), type: p.type, points: p.points, note: p.note, expiresAt: iso(p.expiresAt) })),
    },
    giftCards: {
      bought: bought.map((g) => ({ last4: g.last4, amount: money(g.amountPaise), status: g.status, recipientName: g.recipientName, recipientMobileLast4: g.recipientPhone ? g.recipientPhone.slice(-4) : null, message: g.message, fromName: g.fromName, boughtAt: iso(g.createdAt), expiresAt: iso(g.expiresAt) })),
      redeemed: redeemed.map((g) => ({ last4: g.last4, amount: money(g.amountPaise), redeemedAt: iso(g.redeemedAt) })),
    },
    subscriptions: subs.map((s) => ({
      status: s.status, everyDays: s.frequencyDays, discountPct: s.discountPct, nextBox: iso(s.nextRunAt), payMode: s.payMode, startedAt: iso(s.createdAt), cancelledAt: iso(s.cancelledAt), cancelReason: s.cancelReason,
      items: s.items.map((i) => ({ product: i.variant.product.name, pack: i.variant.label, qty: i.qty })),
      deliverTo: { name: s.shipName, phone: s.shipPhone, line1: s.shipLine1, line2: s.shipLine2, city: s.shipCity, state: s.shipState, pincode: s.shipPincode },
    })),
    reviews: reviews.map((r) => ({ product: r.product.name, rating: r.rating, title: r.title, text: r.body, published: r.approved, verifiedPurchase: r.verifiedPurchase, photos: r._count.photos, writtenAt: iso(r.createdAt) })),
    productQuestions: questions.map((q) => ({ product: q.product.name, nameShown: q.askerName, question: q.question, answer: q.answer, status: q.status, askedAt: iso(q.createdAt) })),
    wishlist: wishlist.map((w) => ({ product: w.product.name, addedAt: iso(w.createdAt) })),
    backInStockAlerts: alerts.map((a) => ({ product: a.variant.product.name, pack: a.variant.label, mobile: a.phone, requestedAt: iso(a.createdAt), notifiedAt: iso(a.notifiedAt) })),
    savedCart: cart ? { updatedAt: iso(cart.changedAt), value: money(cart.valuePaise), items: cartLines.map((l) => ({ product: variantOf.get(l.variantId)?.product.name ?? "No longer sold", pack: variantOf.get(l.variantId)?.label ?? null, qty: l.qty })), remindersSent: [cart.reminder1At, cart.reminder2At].filter(Boolean).map((d) => iso(d)) } : null,
    messagesSentToYou: messages.map((m) => ({ at: iso(m.createdAt), channel: m.channel, type: m.template.startsWith("broadcast:") ? "broadcast" : m.template, status: m.status, to: m.to === u.phone ? "your mobile" : "your email" })),
    consent: {
      whatsappOffersAndReminders: u.marketingOptOut ? "withdrawn" : "given",
      history: consent.map((c) => ({ at: iso(c.createdAt), purpose: c.purpose, granted: c.granted, where: c.source })),
      analyticsCookies: "Stored only in your browser (mc_consent cookie). See or change it on the Privacy & my data page or with Cookie settings in the footer.",
    },
    storeChats: chats.map((c) => ({ startedAt: iso(c.createdAt), status: c.status, nameGiven: c.name, mobileGiven: c.phone, messages: c.messages.map((m) => ({ at: iso(m.createdAt), from: m.from === "CUSTOMER" ? "you" : `Nutri Foodzee${m.staffName ? ` (${m.staffName})` : ""}`, text: m.body })) })),
    privacyRequests: requests.map((r) => ({ number: r.number, type: r.type, status: r.status, requestedAt: iso(r.createdAt), dueBy: iso(r.dueAt), closedAt: iso(r.closedAt), answer: r.resolution })),
    notIncluded: [
      "Notes our staff wrote about your account and orders (internal notes).",
      "The internal rule codes behind the cash-on-delivery check (the score itself is included per order).",
      "Security data: one-time login codes (stored only as one-way hashes), cart-reminder links and gift card codes.",
      "Other people's data, apart from the names and mobile numbers you typed for deliveries and gift cards.",
      "Payment card or UPI details: we never receive them; your payment provider holds them.",
    ],
  };
}

/** Logs a completed download as a DataRequest (EXPORT, DONE). */
export function logExport(userId: string, by: { source: "CUSTOMER" | "STAFF"; actor: string }) {
  return createDataRequest({ type: "EXPORT", source: by.source, userId, status: "DONE", handledBy: by.actor, resolution: "Data downloaded" });
}

export const countRecentExports = (userId: string, since: Date) =>
  db.dataRequest.count({ where: { userId, type: "EXPORT", source: "CUSTOMER", createdAt: { gte: since } } });

export const openRequestCount = () => db.dataRequest.count({ where: { status: { in: ACTIVE_REQUEST_STATUSES } } });

