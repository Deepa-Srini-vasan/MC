import { db } from "@/lib/core/db";
import { redirect } from "next/navigation";
import { pageGuard } from "../guard";
import { FEED_KEY, appVersion, compareVersions, launcherBusy, readHistory, readLastCheck, readLogTail, readStaged, readStatus, runFeedCheck, underLauncher } from "@/lib/core/updates";
import { discardUpdate } from "../../updateActions";
import { CheckButtons, FeedForm, InstallForm, Progress, UploadCard } from "./UpdatesClient";

export const metadata = { title: "Software updates" };
export const dynamic = "force-dynamic";

const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) : "—");
const mb = (n?: number) => (n ? `${(n / 1048576).toFixed(1)} MB` : "");
const RESULT: Record<string, { label: string; cls: string }> = {
  installed: { label: "Installed", cls: "bg-leaf-100 text-leaf-800" },
  "rolled back": { label: "Failed, put back", cls: "bg-grain-100 text-grain-700" },
  failed: { label: "Failed", cls: "bg-red-100 text-red-800" },
};
const KEPT = ["Products, prices and stock", "Orders, invoices and payments", "Customers and their accounts", "Settings, payment and SMS keys", "Uploaded photos and files", "Translations and page content", "Staff accounts and passwords"];

/** Admin → Software updates: install a signed release package, made with updater/make-release.mjs. */
export default async function SoftwareUpdates() {
  const me = await pageGuard("users");
  if (me.role !== "ADMIN") redirect("/admin");
  const version = appVersion();
  const live = underLauncher();

  if (!live) {
    return (
      <div className="grid max-w-4xl gap-6">
        <Header version={version} />
        <section className="card grid gap-2 p-5">
          <h2 className="text-lg font-bold">Not set up on this server</h2>
          <p className="text-sm text-ink-soft">
            Updates from this page work when the store runs under the update launcher on a Linux server (VPS). This copy of the store
            is running without it (for example on a developer’s computer), so nothing can be installed here.
          </p>
          <p className="text-sm text-ink-soft">The developer’s guide is in the project: <b>docs/launch/software-updates.md</b>.</p>
        </section>
        <Kept />
      </div>
    );
  }

  const [feedRow, initialLast] = await Promise.all([db.setting.findUnique({ where: { key: FEED_KEY } }), readLastCheck()]);
  // Look at the release list when the page opens, at most every 6 hours.
  let last = initialLast;
  if (feedRow?.value && (!last || Date.now() - new Date(last.at).getTime() > 6 * 3600_000)) {
    last = await runFeedCheck();
  }
  const status = readStatus();
  const staged = readStaged();
  const history = readHistory();
  const busy = launcherBusy();
  const newer = !!last?.version && compareVersions(last.version, version) > 0;
  const finishedRecently = status.finishedAt && Date.now() - new Date(status.finishedAt).getTime() < 30 * 60_000;
  const failedLog = finishedRecently && status.state !== "done" && status.log ? readLogTail(status.log, 25) : null;
  const lastInstall = history.find((h) => h.result === "installed");

  return (
    <div className="grid max-w-5xl gap-6">
      <Header version={version} />

      <div className="grid gap-4 sm:grid-cols-3">
        <Tile label="Live version" value={`v${version}`} />
        <Tile label="Last updated" value={lastInstall ? when(lastInstall.at) : "—"} />
        <Tile label="Newest available" value={!feedRow?.value ? "Upload only" : last?.error ? "Couldn’t check" : last?.version ? `v${last.version}` : "—"} />
      </div>

      <Progress initial={{ ...status, stagedId: staged?.id ?? null }} waiting={busy} />

      {finishedRecently && !busy && status.state === "done" && (
        <p role="status" className="rounded-xl bg-leaf-50 px-4 py-3 text-sm font-semibold text-leaf-800">✓ {status.message}</p>
      )}
      {finishedRecently && !busy && (status.state === "rolled-back" || status.state === "failed") && (
        <section role="alert" className="card grid gap-2 border-2 border-red-300 p-5">
          <h2 className="text-lg font-bold text-red-800">{status.state === "rolled-back" ? "The update didn’t go through" : "The update failed"}</h2>
          <p className="text-sm">{status.message}</p>
          {failedLog && (
            <details>
              <summary className="cursor-pointer text-sm font-semibold">Details for the developer</summary>
              <pre className="mt-2 max-h-72 overflow-auto rounded-lg bg-ink p-3 text-xs leading-relaxed text-white">{failedLog}</pre>
            </details>
          )}
        </section>
      )}

      {/* ---------- Package waiting to be installed ---------- */}
      {staged && !busy && (
        <section className="card grid gap-4 p-5" aria-labelledby="staged-h">
          {staged.error ? (
            <>
              <h2 id="staged-h" className="text-lg font-bold text-red-800">This package was refused</h2>
              <p className="text-sm">{staged.error}</p>
              <form action={discardUpdate}><button className="btn-ghost">OK</button></form>
            </>
          ) : staged.manifest && (
            <>
              <div>
                <h2 id="staged-h" className="text-lg font-bold">Ready to install: version {staged.manifest.version}</h2>
                <p className="text-xs text-ink-soft">Made {when(staged.manifest.createdAt)} · {mb(staged.manifest.bytes)} · uploaded {when(staged.checkedAt)}</p>
              </div>
              <div>
                <h3 className="text-sm font-bold">What’s new</h3>
                <p className="max-w-[80ch] whitespace-pre-line text-sm">{staged.manifest.notes}</p>
              </div>
              <ul className="grid gap-1 text-sm">
                {staged.checks?.map((c) => (
                  <li key={c.label} className={`flex gap-2 ${c.ok ? "" : c.warnOnly ? "text-grain-700" : "text-red-700"}`}>
                    <span aria-hidden="true">{c.info ? "•" : c.ok ? "✓" : c.warnOnly ? "!" : "✗"}</span>
                    <span>{c.label}{c.detail ? ` (${c.detail})` : ""}</span>
                  </li>
                ))}
              </ul>
              {staged.ok ? (
                <div className="grid gap-2 rounded-xl bg-grain-50 p-4">
                  <p className="text-sm">A backup of the database is made first. If anything goes wrong the store is put back as it was, automatically.</p>
                  <InstallForm id={staged.id} version={staged.manifest.version} needsCode={me.totpEnabled} />
                  {!me.totpEnabled && <p className="text-xs text-ink-soft">Tip: turn on two-step login in My account for extra safety on updates.</p>}
                </div>
              ) : (
                <p className="text-sm font-semibold text-red-700">This package can’t be installed on this store.</p>
              )}
              <form action={discardUpdate}><button className="btn-ghost text-red-700">Remove this package</button></form>
            </>
          )}
        </section>
      )}

      {/* ---------- Get a new version ---------- */}
      <section className="card grid gap-5 p-5" aria-labelledby="get-h">
        <h2 id="get-h" className="text-lg font-bold">Get a new version</h2>
        <div className="grid gap-2">
          <h3 className="text-sm font-bold">Upload a package</h3>
          <p className="max-w-[90ch] text-sm text-ink-soft">Your developer gives you a file named like <b>nutrifoodzee-1.4.0-postgresql-linux-x64.nfz</b>. It is checked before anything is installed: only packages signed with your release key are accepted.</p>
          <UploadCard disabled={busy} />
        </div>
        <div className="grid gap-2 border-t border-line pt-5">
          <h3 className="text-sm font-bold">Automatic check</h3>
          <p className="max-w-[90ch] text-sm text-ink-soft">If your developer publishes releases online, put the address here. The store looks for a new version when this page opens and you download it with one click. You still choose when to install.</p>
          <FeedForm url={feedRow?.value ?? ""} />
          {feedRow?.value && (
            <div className="grid gap-2">
              <p className="text-sm">
                {last?.error ? <span className="text-red-700">Last check {when(last.at)}: {last.error}</span>
                  : last ? <>Last checked {when(last.at)}: {newer ? <b>version {last.version} is available.</b> : "you have the newest version."}</> : "Not checked yet."}
              </p>
              {newer && last?.notes && <p className="max-w-[80ch] whitespace-pre-line rounded-lg bg-leaf-50 p-3 text-sm">{last.notes}</p>}
              <CheckButtons canDownload={newer && !staged} version={last?.version} disabled={busy} />
            </div>
          )}
        </div>
      </section>

      {/* ---------- History ---------- */}
      <section className="grid gap-3" aria-labelledby="hist-h">
        <h2 id="hist-h" className="text-lg font-bold">Update history</h2>
        <div className="card overflow-x-auto">
          {history.length === 0 ? <p className="p-5 text-sm text-ink-soft">No updates yet.</p> : (
            <table className="w-full min-w-[640px] text-sm">
              <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
                <tr><th className="py-2 pl-5">When</th><th>Version</th><th>Result</th><th>By</th><th className="pr-5">Time taken</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {history.map((h) => {
                  const r = RESULT[h.result] ?? { label: h.result, cls: "bg-line" };
                  return (
                    <tr key={`${h.at}-${h.version}`}>
                      <td className="py-2 pl-5">{when(h.at)}</td>
                      <td>{h.from ? `v${h.from} → ` : ""}<b>v{h.version}</b>{h.error && <span className="block max-w-[50ch] text-xs text-red-700">{h.error}</span>}</td>
                      <td><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${r.cls}`}>{r.label}</span></td>
                      <td className="text-xs">{h.by}</td>
                      <td className="pr-5 text-xs">{h.seconds != null ? `${h.seconds} s` : ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <Kept />
    </div>
  );
}

function Header({ version }: { version: string }) {
  return (
    <div>
      <h1 className="page-title">Software updates</h1>
      <p className="max-w-3xl text-sm text-ink-soft">Install new versions of the store yourself. Only the program is replaced: your data stays exactly as it is. You are on version {version}.</p>
    </div>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="card p-4">
      <p className="text-xs font-semibold uppercase text-ink-soft">{label}</p>
      <p className="mt-1 text-xl font-bold">{value}</p>
    </div>
  );
}

function Kept() {
  return (
    <section className="card grid gap-2 p-5" aria-labelledby="kept-h">
      <h2 id="kept-h" className="text-lg font-bold">What an update never changes</h2>
      <ul className="grid gap-1 text-sm sm:grid-cols-2">
        {KEPT.map((k) => <li key={k} className="flex gap-2"><span aria-hidden="true" className="text-leaf-700">✓</span>{k}</li>)}
      </ul>
    </section>
  );
}
