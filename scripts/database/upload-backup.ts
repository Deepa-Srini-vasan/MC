/**
 * Uploads one backup file to the S3-compatible bucket (same signer as the app's uploads) and
 * deletes backups older than the retention period from the bucket.
 *   npx tsx scripts/database/upload-backup.ts <file> [retentionDays]
 * Env: S3_BUCKET, S3_REGION, S3_ENDPOINT (optional), S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY,
 *      BACKUP_S3_PREFIX (default "backups/"). Keep backups in a bucket/prefix that is NOT public.
 */
import fs from "node:fs";
import path from "node:path";
import { deleteObject, objectUrl, putObject, s3ConfigFromEnv } from "../../src/lib/core/storage/s3";
import { sha256Hex, signRequest } from "../../src/lib/core/storage/sigv4";

async function main() {
  const [file, daysArg] = process.argv.slice(2);
  if (!file) throw new Error("usage: upload-backup.ts <file> [retentionDays]");
  const c = s3ConfigFromEnv();
  if (!c) throw new Error("S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY must be set");
  const prefix = process.env.BACKUP_S3_PREFIX ?? "backups/";
  const key = prefix + path.basename(file);
  // Backups can be large; this reads the file into memory (fine up to a few hundred MB).
  await putObject(c, key, fs.readFileSync(file), "application/octet-stream");
  console.log(`uploaded ${key}`);

  const days = Number(daysArg ?? process.env.BACKUP_RETENTION_DAYS ?? 14);
  if (!(days > 0)) return;
  // ListObjectsV2 for the prefix, then delete files older than the retention period.
  const base = objectUrl(c, "").replace(/\/$/, "");
  const url = new URL(c.endpoint ? base : base + "/");
  url.searchParams.set("list-type", "2");
  url.searchParams.set("prefix", prefix);
  const empty = sha256Hex("");
  const { headers } = signRequest({ method: "GET", url, headers: { "x-amz-content-sha256": empty }, payloadHash: empty, region: c.region, service: "s3", accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey });
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) {
    console.warn(`could not list old backups (HTTP ${res.status}); skipping remote cleanup`);
    return;
  }
  const xml = await res.text();
  const cutoff = Date.now() - days * 86_400_000;
  for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
    const k = /<Key>([^<]+)<\/Key>/.exec(m[1])?.[1];
    const mod = /<LastModified>([^<]+)<\/LastModified>/.exec(m[1])?.[1];
    if (k && mod && Date.parse(mod) < cutoff && k.startsWith(prefix) && k !== key) {
      await deleteObject(c, k.replace(/&amp;/g, "&"));
      console.log(`deleted old ${k}`);
    }
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
