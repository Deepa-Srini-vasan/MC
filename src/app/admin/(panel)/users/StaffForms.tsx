"use client";

import { useServerForm } from "@/components/useServerForm";
import {  } from "react";
import { createStaff, updateStaff, resetStaffPassword, updateMyAccount, updateMyPhoto } from "../../staffActions";
import { PasswordField } from "./PasswordField";

type Role = { value: string; label: string; can: string };

function Msg({ state }: { state?: { error?: string; ok?: string } }) {
  if (state?.error) return <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{state.error}</p>;
  if (state?.ok) return <p className="rounded-lg bg-leaf-50 px-3 py-2 text-sm text-leaf-800" role="status">{state.ok}</p>;
  return null;
}

function RolePicker({ roles, value, disabled }: { roles: Role[]; value?: string; disabled?: boolean }) {
  return (
    <fieldset className="grid gap-2" disabled={disabled}>
      <legend className="label">Role</legend>
      {roles.map((r) => (
        <label key={r.value} className="flex cursor-pointer gap-3 rounded-lg border border-line p-3 text-sm has-[:checked]:border-leaf-600 has-[:checked]:bg-leaf-50">
          <input type="radio" name="role" value={r.value} defaultChecked={value ? r.value === value : r.value === "SUPPORT"} className="mt-0.5 accent-leaf-700" />
          <span><b>{r.label}</b><span className="block text-xs text-ink-soft">{r.can}</span></span>
        </label>
      ))}
    </fieldset>
  );
}

export function AddStaffForm({ roles }: { roles: Role[] }) {
  const [state, onSubmit, pending] = useServerForm(createStaff);
  return (
    <form onSubmit={onSubmit} className="card grid gap-4 p-5" key={state?.ok}>
      <h2 className="font-bold">Add a staff member</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor="s-name" className="label">Name</label><input id="s-name" name="name" className="input" required /></div>
        <div><label htmlFor="s-phone" className="label">Mobile number (used to sign in)</label><input id="s-phone" name="phone" className="input" inputMode="numeric" required /></div>
        <div className="sm:col-span-2"><label htmlFor="s-email" className="label">Email (optional)</label><input id="s-email" name="email" type="email" className="input" /></div>
      </div>
      <RolePicker roles={roles} />
      <PasswordField id="s-pw" name="password" label="Temporary password" />
      <Msg state={state} />
      <button className="btn-primary justify-self-start" disabled={pending}>{pending ? "Adding…" : "Add staff member"}</button>
    </form>
  );
}

export function EditStaffForm({ roles, user, isSelf }: { roles: Role[]; user: { id: string; name: string; email: string; role: string; jobTitle: string }; isSelf: boolean }) {
  const [state, onSubmit, pending] = useServerForm(updateStaff);
  return (
    <form onSubmit={onSubmit} className="card grid gap-4 p-5">
      <h2 className="font-bold">Details and role</h2>
      <input type="hidden" name="id" value={user.id} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor="e-name" className="label">Name</label><input id="e-name" name="name" defaultValue={user.name} className="input" required /></div>
        <div><label htmlFor="e-email" className="label">Email</label><input id="e-email" name="email" type="email" defaultValue={user.email} className="input" /></div>
        <div className="sm:col-span-2"><label htmlFor="e-job" className="label">Job title</label><input id="e-job" name="jobTitle" defaultValue={user.jobTitle} className="input" maxLength={60} placeholder="e.g. Warehouse supervisor" /></div>
      </div>
      {isSelf && <input type="hidden" name="role" value={user.role} />}
      <RolePicker roles={roles} value={user.role} disabled={isSelf} />
      {isSelf && <p className="text-xs text-ink-faint">You can’t change your own role. Another admin can.</p>}
      <Msg state={state} />
      <button className="btn-primary justify-self-start" disabled={pending}>{pending ? "Saving…" : "Save changes"}</button>
    </form>
  );
}

export function ResetPasswordForm({ id }: { id: string }) {
  const [state, onSubmit, pending] = useServerForm(resetStaffPassword);
  return (
    <form onSubmit={onSubmit} className="card grid gap-3 p-5" key={state?.ok}>
      <h2 className="font-bold">Reset password</h2>
      <p className="text-sm text-ink-soft">Use this if they’ve forgotten their password. They’ll be signed out everywhere and must pick a new one at next sign-in.</p>
      <input type="hidden" name="id" value={id} />
      <PasswordField id="r-pw" name="password" label="New temporary password" />
      <Msg state={state} />
      <button className="btn-ghost justify-self-start" disabled={pending}>{pending ? "Resetting…" : "Reset password"}</button>
    </form>
  );
}

type Profile = { name: string; email: string; jobTitle: string; altPhone: string; emergencyName: string; emergencyPhone: string };

export function MyAccountForm({ profile, mustChange }: { profile: Profile; mustChange: boolean }) {
  const [state, onSubmit, pending] = useServerForm(updateMyAccount);
  const p = profile;
  return (
    <form onSubmit={onSubmit} className="card grid gap-4 p-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor="m-name" className="label">Your name</label><input id="m-name" name="name" defaultValue={p.name} className="input" required autoComplete="name" /></div>
        <div><label htmlFor="m-job" className="label">Job title</label><input id="m-job" name="jobTitle" defaultValue={p.jobTitle} className="input" maxLength={60} placeholder="e.g. Store manager" /></div>
        <div><label htmlFor="m-email" className="label">Work email</label><input id="m-email" name="email" type="email" defaultValue={p.email} className="input" autoComplete="email" /></div>
        <div><label htmlFor="m-alt" className="label">Alternate mobile</label><input id="m-alt" name="altPhone" defaultValue={p.altPhone} className="input" inputMode="numeric" /></div>
      </div>
      <fieldset className="grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
        <legend className="label">Emergency contact (seen only by admins)</legend>
        <div><label htmlFor="m-ename" className="label">Name and relation</label><input id="m-ename" name="emergencyName" defaultValue={p.emergencyName} className="input" maxLength={80} placeholder="e.g. Ravi (brother)" /></div>
        <div><label htmlFor="m-ephone" className="label">Mobile</label><input id="m-ephone" name="emergencyPhone" defaultValue={p.emergencyPhone} className="input" inputMode="numeric" /></div>
      </fieldset>
      <fieldset className="grid gap-3 border-t border-line pt-4">
        <legend className="label">{mustChange ? "Choose your own password" : "Change password (optional)"}</legend>
        <div><label htmlFor="m-cur" className="label">Current password</label><input id="m-cur" name="current" type="password" className="input" autoComplete="current-password" required={mustChange} /></div>
        <div><label htmlFor="m-new" className="label">New password</label><input id="m-new" name="next" type="password" className="input" autoComplete="new-password" required={mustChange} minLength={10} /></div>
        <div><label htmlFor="m-conf" className="label">Type the new password again</label><input id="m-conf" name="confirm" type="password" className="input" autoComplete="new-password" required={mustChange} /></div>
        <p className="text-xs text-ink-faint">At least 10 characters with letters and a number.</p>
      </fieldset>
      <Msg state={state} />
      <button className="btn-primary justify-self-start" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
    </form>
  );
}

export function PhotoForm({ photoUrl, initials }: { photoUrl: string | null; initials: string }) {
  const [state, onSubmit, pending] = useServerForm(updateMyPhoto);
  return (
    <div className="card flex flex-wrap items-center gap-4 p-5" key={state?.ok}>
      <Avatar url={photoUrl} initials={initials} size={72} />
      <div className="grid flex-1 gap-2">
        <form onSubmit={onSubmit} id="photo-upload" className="grid gap-2">
        <label htmlFor="ph-file" className="label">Profile photo</label>
        <input id="ph-file" name="photo" type="file" accept="image/jpeg,image/png,image/webp" className="text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-leaf-50 file:px-3 file:py-2 file:font-semibold file:text-leaf-800" />
        <p className="text-xs text-ink-faint">JPG, PNG or WebP, up to 5 MB. Only staff can see it.</p>
        </form>
        <Msg state={state} />
        <div className="flex gap-2">
          <button form="photo-upload" className="btn-primary py-2" disabled={pending}>{pending ? "Uploading…" : "Upload photo"}</button>
          {photoUrl && (
            <form onSubmit={onSubmit}><input type="hidden" name="remove" value="1" /><button className="btn-ghost py-2" disabled={pending}>Remove</button></form>
          )}
        </div>
      </div>
    </div>
  );
}

export function Avatar({ url, initials, size = 32 }: { url: string | null; initials: string; size?: number }) {
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
  ) : (
    <span className="grid shrink-0 place-items-center rounded-full bg-leaf-600 font-bold text-white" style={{ width: size, height: size, fontSize: size * 0.38 }} aria-hidden>{initials}</span>
  );
}
