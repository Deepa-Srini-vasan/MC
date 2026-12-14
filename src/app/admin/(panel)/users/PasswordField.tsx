"use client";

import { useState } from "react";

/** Password input with a "Generate" button that creates a strong temporary password to share. */
export function PasswordField({ id, name, label }: { id: string; name: string; label: string }) {
  const [value, setValue] = useState("");
  const [show, setShow] = useState(false);
  function generate() {
    const words = "Ragi Kodo Thinai Samai Kambu Varagu Millet Sprout Harvest Golden".split(" ");
    const pick = () => words[crypto.getRandomValues(new Uint32Array(1))[0] % words.length];
    const n = (crypto.getRandomValues(new Uint32Array(1))[0] % 900) + 100;
    setValue(`${pick()}-${pick()}-${n}`);
    setShow(true);
  }
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      <div className="flex gap-2">
        <input id={id} name={name} type={show ? "text" : "password"} value={value} onChange={(e) => setValue(e.target.value)} className="input font-mono" autoComplete="new-password" required minLength={10} />
        <button type="button" onClick={generate} className="btn-ghost whitespace-nowrap">Generate</button>
        <button type="button" onClick={() => setShow((s) => !s)} className="btn-ghost" aria-label={show ? "Hide password" : "Show password"}>{show ? "Hide" : "Show"}</button>
      </div>
      <p className="mt-1 text-xs text-ink-faint">At least 10 characters with letters and a number. Share it with them privately; they’ll choose their own at first sign-in.</p>
    </div>
  );
}
