import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

/**
 * Time-based one-time passwords (RFC 6238 / RFC 4226), as used by Google Authenticator,
 * Microsoft Authenticator, Authy etc. SHA-1, 6 digits, 30-second steps.
 */
export const TOTP_ISSUER = "Nutri Foodzee Admin";
const DIGITS = 6;
const PERIOD = 30;
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Buffer) {
  let bits = 0, value = 0, out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input: string) {
  const s = input.toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of s) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error("Invalid base32");
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** New random secret: 20 bytes (160 bits), base32 encoded (32 characters). */
export function generateSecret() {
  return base32Encode(randomBytes(20));
}

export function hotp(secretB32: string, counter: number) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = createHmac("sha1", base32Decode(secretB32)).update(msg).digest();
  const off = h[h.length - 1] & 0xf;
  const bin = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(bin % 10 ** DIGITS).padStart(DIGITS, "0");
}

export const currentStep = (now = Date.now()) => Math.floor(now / 1000 / PERIOD);

export function totpCode(secretB32: string, now = Date.now()) {
  return hotp(secretB32, currentStep(now));
}

/**
 * Checks a 6-digit code against the current step ±1 (allows ~30 s of clock drift).
 * Returns the matching time step, or null. Steps at or before `lastStep` are refused,
 * so the same code can't be used twice.
 */
export function verifyTotp(secretB32: string, code: string, opts: { lastStep?: number | null; now?: number } = {}) {
  const c = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(c)) return null;
  const now = currentStep(opts.now);
  let match: number | null = null;
  // Check every candidate (no early exit) so timing doesn't reveal which step matched.
  for (const step of [now - 1, now, now + 1]) {
    const ok = timingSafeEqual(Buffer.from(hotp(secretB32, step)), Buffer.from(c));
    if (ok && match === null) match = step;
  }
  if (match === null) return null;
  if (opts.lastStep != null && match <= opts.lastStep) return null;
  return match;
}

export function otpauthUri(secretB32: string, account: string) {
  const label = `${encodeURIComponent(TOTP_ISSUER)}:${encodeURIComponent(account)}`;
  const q = new URLSearchParams({ secret: secretB32, issuer: TOTP_ISSUER, algorithm: "SHA1", digits: String(DIGITS), period: String(PERIOD) });
  return `otpauth://totp/${label}?${q.toString().replace(/\+/g, "%20")}`;
}

/** "ABCD EFGH IJKL …" for typing into an app by hand. */
export const groupKey = (secretB32: string) => secretB32.match(/.{1,4}/g)?.join(" ") ?? secretB32;

// ---- Recovery codes ----
const RC_CHARS = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o, 1/l/i

export function generateRecoveryCodes(n = 10) {
  const one = () => Array.from({ length: 8 }, () => RC_CHARS[randomInt(RC_CHARS.length)]).join("");
  return Array.from({ length: n }, () => {
    const s = one();
    return `${s.slice(0, 4)}-${s.slice(4)}`;
  });
}

/** Accepts "ABCD EFGH", "abcdefgh", "abcd-efgh". Returns "abcd-efgh" or null. */
export function normaliseRecoveryCode(input: string) {
  const s = input.toLowerCase().replace(/[^a-z0-9]/g, "");
  return s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4)}` : null;
}
