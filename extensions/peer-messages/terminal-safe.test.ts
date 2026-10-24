import assert from "node:assert/strict";
import test from "node:test";
import { terminalSafe } from "./terminal-safe.ts";

test("escape sequences cannot reach the terminal", () => {
  const hostile = "hi\x1b]52;c;cHduZWQ=\x07\x1b[2J\x9b2J\r\x7f";
  const safe = terminalSafe(hostile);
  assert.doesNotMatch(safe, /[\x00-\x08\x0b-\x1f\x7f-\x9f]/);
  assert.equal(safe, "hi\uFFFD]52;c;cHduZWQ=\uFFFD\uFFFD[2J\uFFFD2J\uFFFD\uFFFD");
});

test("ordinary text, newlines, tabs and unicode are kept", () => {
  assert.equal(terminalSafe("a\n\tb ✓ ü"), "a\n\tb ✓ ü");
});
