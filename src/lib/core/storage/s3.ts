import { signRequest, sha256Hex, uriEncode } from "@/lib/core/storage/sigv4";

/**
 * Minimal S3-compatible client (AWS S3, Cloudflare R2, DigitalOcean Spaces): PutObject,
 * GetObject, DeleteObject. Objects are written without an ACL, so they stay private; the
 * site serves them through its own /api/media routes.
 *
 * Env: S3_BUCKET, S3_REGION (R2: "auto"), S3_ENDPOINT (optional; R2/Spaces/MinIO, path-style),
 * S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY.
 */
export type S3Config = {
  bucket: string;
  region: string;
  endpoint?: string;
  accessKeyId: string;
  secretAccessKey: string;
};

const TIMEOUT_MS = 10_000;

export function s3ConfigFromEnv(): S3Config | null {
  const e = process.env;
  if (!e.S3_BUCKET || !e.S3_ACCESS_KEY_ID || !e.S3_SECRET_ACCESS_KEY) return null;
  return {
    bucket: e.S3_BUCKET,
    region: e.S3_REGION || "us-east-1",
    endpoint: e.S3_ENDPOINT || undefined,
    accessKeyId: e.S3_ACCESS_KEY_ID,
    secretAccessKey: e.S3_SECRET_ACCESS_KEY,
  };
}

export function objectUrl(c: S3Config, key: string) {
  const path = key.split("/").map(uriEncode).join("/");
  if (c.endpoint) return `${c.endpoint.replace(/\/+$/, "")}/${uriEncode(c.bucket)}/${path}`;
  return `https://${c.bucket}.s3.${c.region}.amazonaws.com/${path}`;
}

async function send(c: S3Config, method: "GET" | "PUT" | "DELETE", key: string, body?: Buffer, contentType?: string) {
  const url = objectUrl(c, key);
  const payloadHash = body ? sha256Hex(body) : sha256Hex("");
  const extra: Record<string, string> = { "x-amz-content-sha256": payloadHash };
  if (contentType) extra["content-type"] = contentType;
  const { headers } = signRequest({ method, url, headers: extra, payloadHash, region: c.region, service: "s3", accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey });
  return fetch(url, { method, headers, body: body ? new Uint8Array(body) : undefined, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
}

/** Error text without credentials (the S3 error XML only has a code and message). */
async function failure(op: string, key: string, res: Response) {
  const text = (await res.text().catch(() => "")).slice(0, 500);
  const code = /<Code>([^<]+)<\/Code>/.exec(text)?.[1] ?? "";
  return new Error(`S3 ${op} ${key} failed: HTTP ${res.status}${code ? ` ${code}` : ""}`);
}

export async function putObject(c: S3Config, key: string, body: Buffer, contentType: string) {
  const res = await send(c, "PUT", key, body, contentType);
  if (!res.ok) throw await failure("PUT", key, res);
}

/** The object's bytes, or null when it doesn't exist. */
export async function getObject(c: S3Config, key: string): Promise<Buffer | null> {
  const res = await send(c, "GET", key);
  if (res.status === 404) return null;
  if (!res.ok) throw await failure("GET", key, res);
  return Buffer.from(await res.arrayBuffer());
}

export async function deleteObject(c: S3Config, key: string) {
  const res = await send(c, "DELETE", key);
  if (!res.ok && res.status !== 404) throw await failure("DELETE", key, res);
}
