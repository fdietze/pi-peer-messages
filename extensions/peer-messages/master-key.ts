import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

export const MASTER_KEY_BYTES = 32;

/** Read the master key, or undefined if it was never created. */
export function readMasterKey(file: string): Uint8Array | undefined {
  let bytes: Buffer;
  try {
    bytes = fs.readFileSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  // Parse, Don't Validate: a truncated or foreign file must not silently become an identity.
  if (bytes.length !== MASTER_KEY_BYTES) {
    throw new Error(`${file} must contain exactly ${MASTER_KEY_BYTES} bytes, found ${bytes.length}`);
  }
  return new Uint8Array(bytes);
}

/**
 * Read the master key, creating it on first use.
 *
 * Several pi processes may race on the first run. The key is written completely to a private
 * temporary file and then hard-linked into place; `link` fails when the target exists, so
 * exactly one key wins and every process reads that one. A plain write could let a later
 * process overwrite a key whose derived addresses were already handed out.
 */
export function loadOrCreateMasterKey(file: string): Uint8Array {
  const existing = readMasterKey(file);
  if (existing) return existing;
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  fs.writeFileSync(temporary, randomBytes(MASTER_KEY_BYTES), { mode: 0o600, flag: "wx" });
  try {
    fs.linkSync(temporary, file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  } finally {
    fs.unlinkSync(temporary);
  }
  const key = readMasterKey(file);
  if (!key) throw new Error(`${file} disappeared after creation`);
  return key;
}
