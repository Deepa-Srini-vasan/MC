import { db } from "@/lib/core/db";
import { DIET_PREFS, KIDS_AGES, LANGUAGES } from "@/lib/auth/profile";
import { toIstInput } from "@/lib/core/ist";
import type { Choices } from "./SegmentBuilder";

export const STATUS_PILL: Record<string, { label: string; cls: string }> = {
  DRAFT: { label: "Draft", cls: "bg-line text-ink-soft" },
  SCHEDULED: { label: "Scheduled", cls: "bg-sky-100 text-ink" },
  SENDING: { label: "Sending", cls: "bg-grain-100 text-grain-700" },
  SENT: { label: "Sent", cls: "bg-leaf-100 text-leaf-800" },
  CANCELLED: { label: "Stopped", cls: "bg-red-50 text-red-800" },
};

/** Everything the editor needs besides the campaign itself. */
export async function editorData() {
  const now = new Date();
  const [products, categories, coupons] = await Promise.all([
    db.product.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.category.findMany({ select: { id: true, name: true }, orderBy: { sortOrder: "asc" } }),
    db.coupon.findMany({
      where: { isActive: true, OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
      select: { code: true, description: true, usageLimit: true, usedCount: true },
      orderBy: { code: "asc" },
    }),
  ]);
  const choices: Choices = { products, categories, diet: DIET_PREFS, kids: KIDS_AGES, languages: LANGUAGES };
  return {
    choices,
    coupons: coupons.filter((c) => c.usageLimit == null || c.usedCount < c.usageLimit).map(({ code, description }) => ({ code, description })),
    minSchedule: toIstInput(new Date(+now + 5 * 60_000)),
  };
}
