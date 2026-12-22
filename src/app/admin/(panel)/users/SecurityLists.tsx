import { describeDevice, maskPhone, METHOD_LABEL, REASON_LABEL } from "@/lib/auth/staffSecurity";

const when = (d: Date) => d.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

export function ago(d: Date) {
  const mins = Math.round((Date.now() - d.getTime()) / 60_000);
  if (mins < 6) return "Active now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const days = Math.round(h / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

type Session = { id: string; ip: string | null; userAgent: string | null; method: string; createdAt: Date; lastSeenAt: Date };

/** Signed-in devices. `action` (a server action taking FormData with `id`) adds a Sign out button. */
export function SessionList({ sessions, currentSid, action }: { sessions: Session[]; currentSid?: string; action?: (fd: FormData) => Promise<void> }) {
  if (!sessions.length) return <p className="text-sm text-ink-soft">No signed-in devices.</p>;
  return (
    <ul className="divide-y divide-line">
      {sessions.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0 text-sm">
            <p className="font-bold">
              {describeDevice(s.userAgent)}
              {s.id === currentSid && <span className="pill ml-2 bg-leaf-100 text-leaf-800">This device</span>}
            </p>
            <p className="text-xs text-ink-soft">
              <span className="tnum">{s.ip ?? "Unknown IP"}</span> · signed in {when(s.createdAt)} · {METHOD_LABEL[s.method] ?? s.method}
            </p>
            <p className="text-xs text-ink-faint">Last active: {ago(s.lastSeenAt)}</p>
          </div>
          {action && s.id !== currentSid && (
            <form action={action}>
              <input type="hidden" name="id" value={s.id} />
              <button className="btn-ghost py-1.5 text-sm">Sign out</button>
            </form>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Signed-in devices as tiles (My account): this device first, then the six most recent; the rest fold away. */
export function SessionGrid({ sessions, currentSid, action }: { sessions: Session[]; currentSid?: string; action: (fd: FormData) => Promise<void> }) {
  if (!sessions.length) return <p className="text-sm text-ink-soft">No signed-in devices.</p>;
  const sorted = [...sessions].sort((a, b) => Number(b.id === currentSid) - Number(a.id === currentSid));
  const shown = sorted.slice(0, 6);
  const rest = sorted.slice(6);
  const tile = (s: Session) => {
    const mine = s.id === currentSid;
    const active = ago(s.lastSeenAt);
    return (
      <li key={s.id} className={`grid content-between gap-3 rounded-2xl p-4 ring-1 ${mine ? "bg-gradient-to-br from-[#f4faee] to-[#dff0d2] ring-leaf-200" : "bg-white ring-line"}`}>
        <div className="grid gap-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-extrabold text-[#1f3318]">{describeDevice(s.userAgent)}</p>
            {mine
              ? <span className="pill bg-leaf-700 text-white">This device</span>
              : <span className={`pill ${active === "Active now" ? "bg-leaf-100 text-leaf-800" : "bg-[#f1f3ee] text-ink-soft"}`}>{active}</span>}
          </div>
          <p className="text-xs text-ink-soft"><span className="tnum">{s.ip ?? "Unknown IP"}</span> · {METHOD_LABEL[s.method] ?? s.method}</p>
          <p className="text-xs text-ink-faint">Signed in {when(s.createdAt)}{mine && <> · {active.toLowerCase()}</>}</p>
        </div>
        {!mine && (
          <form action={action} className="justify-self-end">
            <input type="hidden" name="id" value={s.id} />
            <button className="btn-ghost py-1.5 text-sm">Sign out</button>
          </form>
        )}
      </li>
    );
  };
  return (
    <div className="grid gap-3">
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{shown.map(tile)}</ul>
      {rest.length > 0 && (
        <details className="group">
          <summary className="cursor-pointer list-none text-sm font-bold text-leaf-700 hover:underline">
            <span className="group-open:hidden">Show {rest.length} more device{rest.length === 1 ? "" : "s"}</span>
            <span className="hidden group-open:inline">Show fewer</span>
          </summary>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{rest.map(tile)}</ul>
        </details>
      )}
    </div>
  );
}

type Attempt = { id: string; phone: string; ok: boolean; reason: string | null; ip: string | null; userAgent: string | null; createdAt: Date };

export function AttemptTable({ attempts, maskPhones }: { attempts: Attempt[]; maskPhones?: boolean }) {
  if (!attempts.length) return <p className="text-sm text-ink-soft">Nothing yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-sm">
        <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
          <tr><th className="py-2 pr-3">When</th>{maskPhones && <th className="pr-3">Mobile</th>}<th className="pr-3">Result</th><th className="pr-3">Device</th><th>IP</th></tr>
        </thead>
        <tbody className="divide-y divide-line">
          {attempts.map((a) => (
            <tr key={a.id}>
              <td className="whitespace-nowrap py-2 pr-3 text-xs">{when(a.createdAt)}</td>
              {maskPhones && <td className="tnum pr-3">{maskPhone(a.phone)}</td>}
              <td className="pr-3">
                <span className={`pill ${a.ok ? "bg-leaf-100 text-leaf-800" : "bg-red-100 text-red-800"}`}>{REASON_LABEL[a.reason ?? ""] ?? (a.ok ? "OK" : "Failed")}</span>
              </td>
              <td className="pr-3 text-xs">{describeDevice(a.userAgent)}</td>
              <td className="tnum text-xs">{a.ip ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
