/**
 * UPI AutoPay for subscription renewals through Razorpay recurring payments (QA-166).
 *
 * 1. First box: the Razorpay order carries a UPI mandate request (customer_id + token block). Paying it
 *    with checkout `recurring: "1"` registers the mandate in the customer's UPI app.
 * 2. After that payment, the payment's token_id is saved on the subscription (mandateRef).
 * 3. Each renewal: a new Razorpay order, then a recurring payment on that token. UPI rules make the bank
 *    debit happen after a pre-debit notice, so the result arrives later by webhook (payment.captured →
 *    the order is confirmed; payment.failed → the customer gets the usual pay link).
 *
 * Switched on with RAZORPAY_AUTOPAY=1 once Razorpay has enabled recurring payments (UPI AutoPay) on the
 * account. Without it renewals use a WhatsApp pay link, as before.
 * TODO(verify against Razorpay docs on the live account): field names below follow Razorpay's
 * "Recurring Payments – UPI" API pages (customers, orders with token, payments/create/recurring).
 */
export const autopayLive = () => process.env.RAZORPAY_AUTOPAY === "1" && !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);

/** Highest amount one renewal may debit. UPI AutoPay without the customer's PIN each time is capped at ₹15,000. */
export const UPI_AUTOPAY_MAX_PAISE = 1_500_000;
export const mandateMaxPaise = (firstBoxPaise: number) => Math.min(UPI_AUTOPAY_MAX_PAISE, Math.max(500_000, firstBoxPaise * 3));

/** Body for the first box's order: a normal order plus the UPI mandate request. */
export function mandateOrderBody(amountPaise: number, receipt: string, customerId: string, now = new Date()) {
  return {
    amount: amountPaise,
    currency: "INR",
    receipt,
    customer_id: customerId,
    method: "upi",
    token: {
      max_amount: mandateMaxPaise(amountPaise),
      expire_at: Math.floor(now.getTime() / 1000) + 5 * 365 * 86400,
      frequency: "as_presented",
    },
  };
}

/** Body for charging a renewal on the saved token. */
export function recurringPaymentBody(p: { amountPaise: number; orderId: string; customerId: string; token: string; email: string | null; phone: string; number: string }) {
  return {
    // Razorpay asks for an email; void@razorpay.com is its placeholder for customers without one.
    email: p.email || "void@razorpay.com",
    contact: `+91${p.phone}`,
    amount: p.amountPaise,
    currency: "INR",
    order_id: p.orderId,
    customer_id: p.customerId,
    token: p.token,
    recurring: "1",
    description: `Subscription renewal ${p.number}`,
    notes: { order: p.number },
  };
}

const auth = () => `Basic ${Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64")}`;

async function rzp<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    method: init?.method ?? "GET",
    headers: { Authorization: auth(), "Content-Type": "application/json" },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Razorpay ${path} failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

/** A Razorpay customer for this person (fail_existing 0 returns the existing one for the same contact). */
export const ensureCustomer = (c: { name: string; phone: string; email: string | null }) =>
  rzp<{ id: string }>("/customers", { method: "POST", body: { name: c.name.slice(0, 50), contact: `+91${c.phone}`, ...(c.email ? { email: c.email } : {}), fail_existing: "0" } });

export const createMandateOrder = (amountPaise: number, receipt: string, customerId: string) =>
  rzp<{ id: string; amount: number }>("/orders", { method: "POST", body: mandateOrderBody(amountPaise, receipt, customerId) });

export const createPlainOrder = (amountPaise: number, receipt: string) =>
  rzp<{ id: string }>("/orders", { method: "POST", body: { amount: amountPaise, currency: "INR", receipt, payment_capture: 1 } });

/** The mandate token created by the first payment, if any. */
export const paymentToken = async (paymentId: string) => (await rzp<{ token_id?: string | null }>(`/payments/${paymentId}`)).token_id ?? null;

export const createRecurringPayment = (body: ReturnType<typeof recurringPaymentBody>) =>
  rzp<{ razorpay_payment_id?: string }>("/payments/create/recurring", { method: "POST", body });
