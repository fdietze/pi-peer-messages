import assert from "node:assert/strict";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import test from "node:test";
import { loadOrCreateMasterKey, readMasterKey } from "./master-key.ts";

function scratch(): string {
  return fs.mkdtempSync(path.join(tmpdir(), "pi-peer-messages-"));
}

test("the master key is created once, private, and then reused", () => {
  const file = path.join(scratch(), "nested", "master.key");
  assert.equal(readMasterKey(file), undefined);
  const key = loadOrCreateMasterKey(file);
  assert.equal(key.length, 32);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(loadOrCreateMasterKey(file), key);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ["master.key"]);
});

test("an existing key is never overwritten by a racing creator", () => {
  const file = path.join(scratch(), "master.key");
  fs.writeFileSync(file, new Uint8Array(32).fill(1), { mode: 0o600 });
  assert.deepEqual(loadOrCreateMasterKey(file), new Uint8Array(32).fill(1));
});

test("a key file of the wrong length is rejected", () => {
  const file = path.join(scratch(), "master.key");
  fs.writeFileSync(file, "short");
  assert.throws(() => loadOrCreateMasterKey(file), /exactly 32 bytes/);
});
