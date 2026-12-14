import crypto from "node:crypto";

/**
 * AWS Signature Version 4 (header-based), written with node:crypto so we don't need the AWS SDK.
 * Works for AWS S3, Cloudflare R2 and DigitalOcean Spaces (all accept SigV4).
 * Spec: https://docs.aws.amazon.com/IAM/latest/UserGuide/create-signed-request.html
 */
export type SignInput = {
  method: string;
  url: string | URL;
  /** Extra headers to sign and send (e.g. content-type, x-amz-content-sha256, range). */
  headers?: Record<string, string>;
  /** Hex SHA-256 of the body. S3 also wants this sent as the x-amz-content-sha256 header. */
  payloadHash: string;
  region: string;
  service: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Signing time; defaults to now. */
  date?: Date;
};

export const sha256Hex = (data: string | Buffer | Uint8Array) => crypto.createHash("sha256").update(data).digest("hex");
const hmac = (key: crypto.BinaryLike, data: string) => crypto.createHmac("sha256", key).update(data).digest();

/** RFC 3986 encoding as SigV4 wants it (encodeURIComponent leaves !'()* alone). */
export const uriEncode = (s: string) =>
  encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());

/** "20150830T123600Z" */
export const amzDate = (d: Date) => d.toISOString().replace(/[:-]|\.\d{3}/g, "");

function canonicalQuery(u: URL) {
  const pairs: [string, string][] = [];
  u.searchParams.forEach((v, k) => pairs.push([uriEncode(k), uriEncode(v)]));
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  return pairs.map(([k, v]) => `${k}=${v}`).join("&");
}

/**
 * Returns the headers to send (the given ones plus host, x-amz-date and Authorization).
 * The URL path must already be encoded the way the server will see it (S3: each key segment
 * through uriEncode, "/" kept); it is used as-is, not encoded a second time.
 */
export function signRequest(input: SignInput) {
  const u = typeof input.url === "string" ? new URL(input.url) : input.url;
  const when = amzDate(input.date ?? new Date());
  const day = when.slice(0, 8);

  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.headers ?? {})) headers[k.toLowerCase()] = String(v).trim().replace(/\s+/g, " ");
  headers.host = u.host;
  headers["x-amz-date"] = when;

  const names = Object.keys(headers).sort();
  const signedHeaders = names.join(";");
  const canonicalHeaders = names.map((n) => `${n}:${headers[n]}\n`).join("");
  const canonicalRequest = [input.method.toUpperCase(), u.pathname || "/", canonicalQuery(u), canonicalHeaders, signedHeaders, input.payloadHash].join("\n");

  const scope = `${day}/${input.region}/${input.service}/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", when, scope, sha256Hex(canonicalRequest)].join("\n");

  const kDate = hmac(`AWS4${input.secretAccessKey}`, day);
  const kRegion = hmac(kDate, input.region);
  const kService = hmac(kRegion, input.service);
  const kSigning = hmac(kService, "aws4_request");
  const signature = crypto.createHmac("sha256", kSigning).update(stringToSign).digest("hex");

  const authorization = `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  const out: Record<string, string> = { ...headers, authorization };
  delete out.host; // fetch sets Host itself from the URL
  return { headers: out, signature, canonicalRequest, stringToSign };
}
