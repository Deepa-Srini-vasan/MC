"use client";

import { useEffect, useRef, useState } from "react";
import { useServerForm } from "@/components/useServerForm";
import { checkForUpdate, downloadUpdate, installUpdate, saveFeedUrl, type UpdateResult } from "../../updateActions";

type Status = { state: string; step?: number; steps?: string[]; message?: string; version?: string; stagedId?: string | null; updatedAt?: string };
const ACTIVE = ["verifying", "running"];

/**
 * Watches the launcher while a package is checked or installed and shows each step.
 * Reloads the page when it finishes (after an update the page must come from the new version).
 */
export function Progress({ initial, waiting: initialWaiting }: { initial: Status; waiting: boolean }) {
  const [s, setS] = useState<Status>(initial);
  const [lost, setLost] = useState(false);
  const seenActive = useRef(ACTIVE.includes(initial.state));
  const active = ACTIVE.includes(s.state) || initialWaiting;

  useEffect(() => {
    const onKick = () => {
      seenActive.current = true;
      setS((x) => ({ ...x, state: "verifying", message: "Waiting for the server…" }));
    };
    window.addEventListener("nfz-update-started", onKick);
    return () => window.removeEventListener("nfz-update-started", onKick);
  }, []);

  useEffect(() => {
    if (!active) return;
    let stop = false;
    let fails = 0;
    const startedWaiting = Date.now();
    const tick = async () => {
      try {
        const r = await fetch("/api/admin/updates/status", { cache: "no-store", headers: { Accept: "application/json" } });
        const j = (await r.json()) as Status;
        if (stop) return;
        fails = 0;
        setLost(false);
        if (ACTIVE.includes(j.state)) seenActive.current = true;
        setS(j);
        const finished = !ACTIVE.includes(j.state) && (seenActive.current || Date.now() - startedWaiting > 6000);
        if (finished) {
          stop = true;
          window.location.reload();
          return;
        }
      } catch {
        // The store restarts during an update: a few failed checks are normal.
        if (++fails > 3) setLost(true);
      }
      if (!stop) setTimeout(tick, 1500);
    };
    const t = setTimeout(tick, 800);
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [active]);

  if (!active) return null;
  const steps = s.steps ?? [];
  const installing = s.state === "running";
  return (
    <section role="status" aria-live="polite" className="card grid gap-3 border-2 border-leaf-600 p-5">
      <h2 className="text-lg font-bold">{installing ? `Installing version ${s.version ?? ""}` : "Checking the package…"}</h2>
      {installing && (
        <>
          <p className="text-sm text-ink-soft">Keep this page open. Customers see a short “back in a minute” page while the store switches over.</p>
          <ol className="grid gap-1.5 text-sm">
            {steps.map((label, i) => {
              const done = (s.step ?? 0) > i;
              const now = s.step === i;
              return (
                <li key={label} className={`flex items-center gap-2 ${done ? "text-leaf-700" : now ? "font-semibold" : "text-ink-faint"}`}>
                  <span aria-hidden="true" className={`grid h-5 w-5 place-items-center rounded-full text-[11px] ${done ? "bg-leaf-600 text-white" : now ? "animate-pulse bg-grain-300 text-ink" : "bg-line"}`}>{done ? "✓" : i + 1}</span>
                  {label}
                  {now && <span className="sr-only">(in progress)</span>}
                </li>
              );
            })}
          </ol>
        </>
      )}
      {s.message && <p className="text-sm">{s.message}</p>}
      {lost && <p className="text-sm text-ink-soft">The store is restarting. This page will carry on by itself.</p>}
    </section>
  );
}

/** Upload with a progress bar. A plain fetch can't report upload progress, so this uses XMLHttpRequest. */
export function UploadCard({ disabled }: { disabled: boolean }) {
  const [pct, setPct] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const send = (file: File) => {
    setError(null);
    if (!/\.nfz$/i.test(file.name)) return setError("Choose the update package: a file ending in .nfz");
    setPct(0);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/admin/updates/upload");
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.upload.onprogress = (e) => e.lengthComputable && setPct(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      let j: { ok?: boolean; error?: string } = {};
      try {
        j = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status === 200 && j.ok) {
        setPct(100);
        window.dispatchEvent(new Event("nfz-update-started"));
      } else {
        setPct(null);
        setError(j.error ?? "The upload didn’t work. Please try again.");
      }
      if (input.current) input.current.value = "";
    };
    xhr.onerror = () => {
      setPct(null);
      setError("The upload stopped. Check the internet connection and try again.");
    };
    xhr.send(file);
  };

  return (
    <div className="grid gap-3">
      <label htmlFor="pkg" className="label">Update package (.nfz)</label>
      <input
        ref={input}
        id="pkg"
        type="file"
        accept=".nfz"
        disabled={disabled || pct !== null}
        className="input max-w-md"
        onChange={(e) => e.currentTarget.files?.[0] && send(e.currentTarget.files[0])}
      />
      {pct !== null && (
        <div className="grid max-w-md gap-1">
          <div className="h-2 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Upload progress">
            <div className="h-full rounded-full bg-leaf-600 transition-[width]" style={{ width: `${pct}%` }} />
          </div>
          <p className="text-xs text-ink-soft">{pct < 100 ? `Uploading… ${pct}%` : "Uploaded. Checking the package…"}</p>
        </div>
      )}
      {error && <p role="alert" className="max-w-md rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
    </div>
  );
}

function Feedback({ state }: { state: UpdateResult }) {
  if (state?.error) return <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{state.error}</p>;
  if (state?.ok) return <p role="status" className="text-sm text-leaf-700">{state.ok}</p>;
  return null;
}

export function InstallForm({ id, version, needsCode }: { id: string; version: string; needsCode: boolean }) {
  const [state, onSubmit, pending] = useServerForm(installUpdate);
  useEffect(() => {
    if (state?.ok) window.dispatchEvent(new Event("nfz-update-started"));
  }, [state]);
  return (
    <form
      onSubmit={(e) => {
        if (!confirm(`Install version ${version} now? The store pauses for about a minute while it switches over.`)) return e.preventDefault();
        onSubmit(e);
      }}
      className="grid gap-3 sm:grid-cols-2"
    >
      <input type="hidden" name="id" value={id} />
      <div>
        <label htmlFor="up-pw" className="label">Your password</label>
        <input id="up-pw" name="password" type="password" autoComplete="current-password" className="input" required />
      </div>
      {needsCode && (
        <div>
          <label htmlFor="up-code" className="label">Two-step code</label>
          <input id="up-code" name="code" inputMode="numeric" autoComplete="one-time-code" className="input" placeholder="123 456" required />
        </div>
      )}
      <div className="grid gap-2 sm:col-span-2">
        <button className="btn-primary justify-self-start" disabled={pending || !!state?.ok}>{pending ? "Starting…" : `Install version ${version}`}</button>
        <Feedback state={state} />
      </div>
    </form>
  );
}

export function FeedForm({ url }: { url: string }) {
  const [state, onSubmit, pending] = useServerForm(saveFeedUrl);
  return (
    <form onSubmit={onSubmit} className="grid gap-2">
      <label htmlFor="feed" className="label">Release list address (latest.json)</label>
      <div className="flex flex-wrap gap-2">
        <input id="feed" name="feedUrl" type="url" defaultValue={url} className="input min-w-0 flex-1 basis-80" placeholder="https://updates.example.com/nutrifoodzee/latest.json" />
        <button className="btn-ghost" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
      </div>
      <Feedback state={state} />
    </form>
  );
}

function ActionButton({ action, label, pendingLabel, primary, onOk }: { action: () => Promise<UpdateResult>; label: string; pendingLabel: string; primary?: boolean; onOk?: () => void }) {
  const [state, setState] = useState<UpdateResult>(undefined);
  const [pending, setPending] = useState(false);
  return (
    <div className="grid justify-items-start gap-2">
      <button
        type="button"
        className={primary ? "btn-primary" : "btn-ghost"}
        disabled={pending}
        onClick={async () => {
          setPending(true);
          const r = await action();
          setState(r);
          setPending(false);
          if (r?.ok) onOk?.();
        }}
      >
        {pending ? pendingLabel : label}
      </button>
      <Feedback state={state} />
    </div>
  );
}

export function CheckButtons({ canDownload, version, disabled }: { canDownload: boolean; version?: string; disabled: boolean }) {
  return (
    <div className="flex flex-wrap items-start gap-3">
      <ActionButton action={checkForUpdate} label="Check now" pendingLabel="Checking…" />
      {canDownload && !disabled && (
        <ActionButton action={downloadUpdate} label={`Download version ${version}`} pendingLabel="Downloading…" primary onOk={() => window.dispatchEvent(new Event("nfz-update-started"))} />
      )}
    </div>
  );
}
