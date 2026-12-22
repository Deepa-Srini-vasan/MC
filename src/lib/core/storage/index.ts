import fs from "node:fs/promises";
import path from "node:path";
import { deleteObject, getObject, putObject, s3ConfigFromEnv, type S3Config } from "@/lib/core/storage/s3";

/**
 * Where uploaded files live. STORAGE=s3 uses an S3-compatible bucket (see s3.ts);
 * anything else (the default) uses the local folder UPLOAD_DIR (default ./uploads).
 * Keys are flat file names like "3f9c…e1.jpg"; S3_PREFIX (default "uploads/") is put in front.
 */
export interface Storage {
  mode: "local" | "s3";
  put(name: string, data: Buffer, contentType: string): Promise<void>;
  get(name: string): Promise<Buffer | null>;
  remove(name: string): Promise<void>;
}

function local(): Storage {
  const dir = path.resolve(process.env.UPLOAD_DIR || "uploads");
  return {
    mode: "local",
    async put(name, data) {
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, name), data, { flag: "wx" });
    },
    async get(name) {
      try {
        return await fs.readFile(path.join(dir, name));
      } catch {
        return null;
      }
    },
    async remove(name) {
      await fs.rm(path.join(dir, name), { force: true });
    },
  };
}

function s3(c: S3Config): Storage {
  const prefix = (process.env.S3_PREFIX ?? "uploads/").replace(/^\/+/, "");
  return {
    mode: "s3",
    put: (name, data, type) => putObject(c, prefix + name, data, type),
    async get(name) {
      try {
        return await getObject(c, prefix + name);
      } catch (e) {
        console.error("[storage]", e instanceof Error ? e.message : e);
        return null;
      }
    },
    // Cleanup only: a failed delete leaves an orphan file, which is better than failing the request.
    async remove(name) {
      await deleteObject(c, prefix + name).catch((e) => console.error("[storage]", e instanceof Error ? e.message : e));
    },
  };
}

let cached: Storage | null = null;

export function storageMode(): "local" | "s3" {
  return process.env.STORAGE === "s3" ? "s3" : "local";
}

export function storage(): Storage {
  if (cached) return cached;
  if (storageMode() === "s3") {
    const c = s3ConfigFromEnv();
    if (!c) throw new Error("STORAGE=s3 needs S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY");
    cached = s3(c);
  } else cached = local();
  return cached;
}
