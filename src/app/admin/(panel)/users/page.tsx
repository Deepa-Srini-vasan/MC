import Link from "next/link";
import { db } from "@/lib/core/db";
import { ROLE_INFO, STAFF_ROLES, twoStepPolicy } from "@/lib/auth/auth";
import { AttemptTable } from "./SecurityLists";
import { TwoStepPolicyForm } from "./SecurityForms";
import { pageGuard } from "../guard";
import { AddStaffForm, Avatar } from "./StaffForms";
import { initialsOf } from "@/lib/auth/profile";
import { RowActions } from "../RowActions";
import { switchStaff } from "../../switchActions";

export const metadata = { title: "Staff & roles" };

export default async function StaffPage() {
  const me = await pageGuard("users");
  const staff = await db.user.findMany({ where: { role: { in: [...STAFF_ROLES] } }, orderBy: [{ staffActive: "desc" }, { role: "asc" }, { name: "asc" }] });
  const roles = STAFF_ROLES.map((r) => ({ value: r, ...ROLE_INFO[r] }));
  const now = new Date();
  const [policy, failed] = await Promise.all([
    twoStepPolicy(),
    db.staffLoginAttempt.findMany({ where: { ok: false }, orderBy: { createdAt: "desc" }, take: 50 }),
  ]);
  return (
    <div className="grid max-w-5xl gap-6">
      <div className="grid gap-1">
        <h1 className="page-title">Staff & roles</h1>
        <p className="text-sm text-ink-soft">People who can sign in to this admin panel. Each person gets their own login, and their role decides which sections they see.</p>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[800px] text-sm">
          <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
            <tr><th className="px-4 py-3">Name</th><th>Mobile</th><th>Role</th><th>Last sign-in</th><th>Two-step</th><th className="px-4">Status</th><th scope="col" className="row-actions px-4">Actions</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {staff.map((u) => {
              const locked = u.lockedUntil && u.lockedUntil > now;
              return (
                <tr key={u.id} className={u.staffActive ? "" : "opacity-60"}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <Avatar url={u.avatarFile ? `/api/admin/avatar/${u.avatarFile}` : null} initials={initialsOf(u.name ?? u.phone)} size={34} />
                      <div>
                        <Link href={`/admin/users/${u.id}`} className="font-semibold text-leaf-700 hover:underline">{u.name ?? "—"}</Link>
                        {u.id === me.id && <span className="ml-2 text-xs text-ink-faint">(you)</span>}
                        <span className="block text-xs text-ink-faint">{[u.jobTitle, u.email].filter(Boolean).join(" · ")}</span>
                      </div>
                    </div>
                  </td>
                  <td className="tnum">{u.phone}</td>
                  <td className="whitespace-nowrap">{ROLE_INFO[u.role]?.label ?? u.role}</td>
                  <td className="whitespace-nowrap text-xs">{u.lastLoginAt ? u.lastLoginAt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "Never"}</td>
                  <td>{u.totpEnabled ? <span className="pill bg-leaf-100 text-leaf-800">On</span> : <span className="pill bg-line text-ink-soft">Off</span>}</td>
                  <td className="px-4">
                    {!u.staffActive ? <span className="pill bg-line text-ink-soft">Switched off</span>
                      : locked ? <span className="pill bg-red-100 text-red-800">Locked</span>
                      : u.mustChangePassword ? <span className="pill bg-grain-100 text-grain-700">Temporary password</span>
                      : <span className="pill bg-leaf-100 text-leaf-800">Active</span>}
                  </td>
                  <td className="row-actions px-4"><RowActions label={u.name ?? u.phone} edit={`/admin/users/${u.id}`} toggle={u.id === me.id ? undefined : { action: switchStaff, id: u.id, on: u.staffActive, confirm: `Switch off ${u.name ?? u.phone}? They are signed out and can't sign in until switched on.` }} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <AddStaffForm roles={roles} />
      <section className="card grid gap-4 p-5" aria-labelledby="sec-h">
        <div className="grid gap-1">
          <h2 id="sec-h" className="font-bold">Sign-in security</h2>
          <p className="text-sm text-ink-soft">Two-step login asks for a code from an authenticator app after the password. Staff set it up from My account.</p>
        </div>
        <TwoStepPolicyForm admins={policy.admins} all={policy.allStaff} meHas2fa={me.totpEnabled} />
        <div className="grid gap-2 border-t border-line pt-4">
          <h3 className="font-bold">Recent failed sign-ins</h3>
          <p className="text-xs text-ink-faint">Last 50 failed attempts on the staff sign-in page. Numbers are partly hidden.</p>
          <AttemptTable attempts={failed} maskPhones />
        </div>
      </section>
      <section className="card grid gap-2 p-5 text-sm">
        <h2 className="font-bold">What each role can do</h2>
        <dl className="grid gap-1.5">
          {roles.map((r) => <div key={r.value} className="flex gap-3"><dt className="w-24 shrink-0 font-semibold">{r.label}</dt><dd className="text-ink-soft">{r.can}</dd></div>)}
        </dl>
        <p className="text-xs text-ink-faint">Everyone can change their own name and password from “My account”. There must always be at least one active Admin.</p>
      </section>
    </div>
  );
}
