import assert from "node:assert/strict";
import test from "node:test";
import { encodeReply, encodeRequest, parseReply, parseRequest } from "./wire-protocol.ts";

const bytes = (s: string) => new TextEncoder().encode(s);

test("requests and replies round-trip", () => {
  assert.deepEqual(parseRequest(encodeRequest({ text: "hallo ✓" })), { text: "hallo ✓" });
  assert.deepEqual(parseReply(encodeReply({ ok: true })), { ok: true });
  assert.deepEqual(parseReply(encodeReply({ ok: false, error: "no" })), { ok: false, error: "no" });
});

test("malformed input is rejected", () => {
  assert.throws(() => parseRequest(bytes('{"text":1}')));
  assert.throws(() => parseRequest(bytes("null")));
  assert.throws(() => parseRequest(new Uint8Array([0xff])));
  assert.throws(() => parseReply(bytes('{"ok":false}')));
});

test("a peer's reply error is bounded and terminal-safe", () => {
  const reply = parseReply(encodeReply({ ok: false, error: `\x1b]0;pwned\x07${"x".repeat(1000)}` }));
  assert.equal(reply.ok, false);
  if (!reply.ok) {
    assert.equal(reply.error.length, 200);
    assert.doesNotMatch(reply.error, /\x1b|\x07/);
  }
});

test("a request carries only the text", () => {
  assert.equal(new TextDecoder().decode(encodeRequest({ text: "x", extra: 1 } as never)), '{"text":"x"}');
});
