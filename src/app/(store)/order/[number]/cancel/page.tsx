import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/core/db";
import { currentUser } from "@/lib/auth/auth";
import { getSettings } from "@/lib/core/settings";
import { rupees } from "@/lib/core/money";
import { CANCEL_REASONS, cancelBlock, refundOnCancel } from "@/lib/orders/orderSelfServiceRules";
import { getT } from "@/i18n/server";
import { CancelForm } from "./CancelForm";
import { ContactLine } from "../ContactLine";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("order.page.cancelOrder"), robots: { index: false } };
}

export default async function CancelOrderPage({ params }: { params: Promise<{ number: string }> }) {
  const { number } = await params;
  const user = await currentUser();
  if (!user) redirect(`/login?next=/order/${encodeURIComponent(number)}/cancel`);
  const order = await db.order.findFirst({ where: { number, userId: user.id } });
  if (!order) notFound();
  const [t, settings] = await Promise.all([getT(), getSettings()]);
  const block = cancelBlock(order, settings.customerCancelOn === 1);
  const back = <Link href={`/order/${order.number}`} className="text-sm text-ink-soft hover:underline">← {t("order.self.backTo", { number: order.number })}</Link>;

  if (block) {
    return (
      <div className="wrap grid max-w-2xl gap-4 py-10">
        {back}
        <div className="card grid gap-3 p-6">
          <h1 className="text-2xl font-bold">{t("order.self.cancelTitle", { number: order.number })}</h1>
          <p>{t.dyn(`order.self.err.${block}`, undefined, t("order.self.err.CLOSED"))}</p>
          {block !== "CLOSED" && <ContactLine />}
        </div>
      </div>
    );
  }

  const refund = refundOnCancel(order);
  return (
    <div className="wrap grid max-w-2xl gap-6 py-10">
      <div>
        {back}
        <h1 className="mt-1 text-3xl font-bold">{t("order.self.cancelTitle", { number: order.number })}</h1>
        <p className="mt-1 text-ink-soft">{t("order.self.cancelIntro")}</p>
      </div>
      <CancelForm
        number={order.number}
        reasons={CANCEL_REASONS.map((r) => ({ key: r, label: t(`order.self.reason.${r}`) }))}
        refund={{ total: rupees(refund.totalPaise, { decimals: true }), wallet: rupees(refund.walletPartPaise, { decimals: true }), hasTotal: refund.totalPaise > 0, hasWalletPart: refund.walletPartPaise > 0, choose: refund.originalPaise > 0 }}
      />
    </div>
  );
}
