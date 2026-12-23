#!/usr/bin/env node
/**
 * Makes the release signing key pair, once, on the developer's computer.
 *
 *   node updater/keygen.mjs
 *
 * - Private key: ~/.nutrifoodzee/release-signing-key.pem (only you can read it). It signs every
 *   package. Keep a backup somewhere safe and offline: without it you can't make updates the live
 *   store will accept; anyone who has it can. Never put it in the project, GitHub or chat.
 * - Public key: updater/release-public-key.pub, inside the project. Every release carries it, and
 *   the live store checks packages against the copy it already has.
 * Refuses to replace an existing key: a new key means the live store must be set up again by hand.
 */
import { generateKeyPairSync } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const privFile = process.env.NFZ_SIGNING_KEY || path.join(os.homedir(), ".nutrifoodzee", "release-signing-key.pem");
const pubFile = process.env.NFZ_RELEASE_PUBLIC_KEY || path.join(here, "release-public-key.pub");

if (fs.existsSync(privFile)) {
  console.error(`A signing key already exists at ${privFile}. Not replacing it.`);
  process.exit(1);
}
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
fs.mkdirSync(path.dirname(privFile), { recursive: true, mode: 0o700 });
fs.writeFileSync(privFile, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
const der = publicKey.export({ type: "spki", format: "der" }).toString("base64");
fs.writeFileSync(pubFile, `-----BEGIN NUTRI FOODZEE RELEASE KEY-----\n${der}\n-----END NUTRI FOODZEE RELEASE KEY-----\n`);
console.log(`Private key (keep secret, back it up): ${privFile}`);
console.log(`Public key (goes in every release):    ${path.relative(process.cwd(), pubFile)}`);
