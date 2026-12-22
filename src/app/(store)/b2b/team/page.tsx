import { db } from "@/lib/core/db";
import { requireApprovedBusiness, MEMBER_ROLES } from "@/lib/b2b/b2b";
import { changeMember } from "./actions";
import { AddMemberForm } from "./AddMemberForm";
import { getT, getLocale } from "@/i18n/server";
import { formatDate } from "@/i18n/format";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("b2b.meta.team") };
}

export default async function Team() {
  const b = await requireApprovedBusiness();
  const [ownerUser, members, orderCounts] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: b.userId } }),
    db.businessMember.findMany({ where: { businessId: b.id }, include: { user: true }, orderBy: { createdAt: "asc" } }),
    db.order.groupBy({ by: ["userId"], where: { businessId: b.id }, _count: true }),
  ]);
  const isOwner = b.memberRole === "OWNER";
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const role = (k: string, f: "label" | "can") => t.dyn(`b2b.team.roles.${k}.${f}`, undefined, MEMBER_ROLES[k as keyof typeof MEMBER_ROLES]?.[f] ?? k);
  const ordersBy = (uid: string) => orderCounts.find((o) => o.userId === uid)?._count ?? 0;
  return (
    <div className="grid max-w-3xl gap-6">
      <p className="text-sm text-ink-soft">{t("b2b.team.intro")}</p>
      <div className="card divide-y divide-line">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <span><b>{ownerUser.name ?? b.contactName}</b><span className="block text-xs text-ink-faint">{ownerUser.phone} · {t("b2b.team.orders", { count: ordersBy(ownerUser.id) })}</span></span>
          <span className="pill bg-leaf-100 text-leaf-800">{role("OWNER", "label")}</span>
        </div>
        {members.map((m) => (
          <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
            <span><b>{m.user.name ?? "—"}</b><span className="block text-xs text-ink-faint">{m.user.phone} · {t("b2b.team.added", { date: formatDate(m.createdAt, locale) })} · {t("b2b.team.orders", { count: ordersBy(m.userId) })}</span></span>
            {isOwner ? (
              <div className="flex flex-wrap items-center gap-2">
                <form action={changeMember} className="flex items-center gap-2">
                  <input type="hidden" name="id" value={m.id} />
                  <label htmlFor={`r-${m.id}`} className="sr-only">{t("b2b.team.role")}</label>
                  <select id={`r-${m.id}`} name="role" defaultValue={m.role} className="input w-auto py-1.5">
                    <option value="BUYER">{role("BUYER", "label")}</option><option value="ACCOUNTS">{role("ACCOUNTS", "label")}</option>
                  </select>
                  <input type="hidden" name="op" value="role" />
                  <button className="btn-ghost py-1.5">{t("b2b.team.save")}</button>
                </form>
                <form action={changeMember}><input type="hidden" name="id" value={m.id} /><input type="hidden" name="op" value="remove" /><button className="text-sm text-red-700 underline">{t("b2b.team.remove")}</button></form>
              </div>
            ) : (
              <span className="pill bg-line text-ink-soft">{role(m.role, "label")}</span>
            )}
          </div>
        ))}
      </div>
      {isOwner ? <AddMemberForm /> : <p className="text-sm text-ink-soft">{t("b2b.team.ownerOnly")}</p>}
      <dl className="grid gap-2 text-sm">
        {Object.keys(MEMBER_ROLES).map((k) => <div key={k} className="flex gap-2"><dt className="w-20 shrink-0 break-words font-semibold">{role(k, "label")}</dt><dd className="min-w-0 text-ink-soft">{role(k, "can")}</dd></div>)}
      </dl>
    </div>
  );
}
