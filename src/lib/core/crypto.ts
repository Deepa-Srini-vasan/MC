import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Encryption at rest for staff authenticator secrets (AES-256-GCM).
 * Key: TOTP_ENC_KEY = 32 random bytes, base64 (e.g. `openssl rand -base64 32`).
 * In development without the variable a dev-only key is derived from SESSION_SECRET (with a warning).
 * In production two-step login can't be switched on until the key is set.
 */
let warned = false;

export function totpKeyAvailable() {
  if (process.env.TOTP_ENC_KEY) return true;
  return process.env.NODE_ENV !== "production";
}

function key(): Buffer {
  const raw = process.env.TOTP_ENC_KEY;
  if (raw) {
    const k = Buffer.from(raw, "base64");
    if (k.length !== 32) throw new Error("TOTP_ENC_KEY must be 32 bytes, base64 encoded");
    return k;
  }
  if (process.env.NODE_ENV === "production") throw new Error("TOTP_ENC_KEY is not set");
  if (!warned) {
    warned = true;
    console.warn("[security] TOTP_ENC_KEY is not set: using a development-only key for two-step login secrets. Set it before going live.");
  }
  return createHash("sha256").update(`dev-totp-key:${process.env.SESSION_SECRET ?? "dev"}`).digest();
}

/** Returns "v1.<iv>.<tag>.<ciphertext>" (base64url parts). */
export function encryptSecret(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), enc.toString("base64url")].join(".");
}

export function decryptSecret(box: string) {
  const [v, iv, tag, enc] = box.split(".");
  if (v !== "v1" || !iv || !tag || !enc) throw new Error("Unreadable secret");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(enc, "base64url")), d.final()]).toString("utf8");
}

/** Constant-time string comparison (hashes both so lengths never leak). */
export function safeEqual(a: string, b: string) {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb) && a.length === b.length;
}
