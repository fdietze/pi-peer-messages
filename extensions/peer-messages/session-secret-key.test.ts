import assert from "node:assert/strict";
import test from "node:test";
import { deriveSessionSecretKey } from "./session-secret-key.ts";

const master = new Uint8Array(32).fill(7);
const session = { id: "019a-session", timestamp: "2026-01-01T00:00:00.000Z" };

test("the same session always derives the same 32-byte key", () => {
  const key = deriveSessionSecretKey(master, session);
  assert.equal(key.length, 32);
  assert.deepEqual(deriveSessionSecretKey(master, { ...session }), key);
});

test("a different id, timestamp or master key derives a different key", () => {
  const key = deriveSessionSecretKey(master, session);
  assert.notDeepEqual(deriveSessionSecretKey(master, { ...session, id: "other" }), key);
  assert.notDeepEqual(deriveSessionSecretKey(master, { ...session, timestamp: "2026-01-01T00:00:00.001Z" }), key);
  assert.notDeepEqual(deriveSessionSecretKey(new Uint8Array(32).fill(8), session), key);
});

test("id and timestamp cannot be shifted into each other", () => {
  assert.notDeepEqual(
    deriveSessionSecretKey(master, { id: "a b", timestamp: "c" }),
    deriveSessionSecretKey(master, { id: "a", timestamp: "b c" }),
  );
});
