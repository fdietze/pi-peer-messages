import assert from "node:assert/strict";
import test from "node:test";
import { hasAnyReachabilityMarker, hasReachabilityMarker, REACHABILITY_MARKER_TYPE } from "./reachability-marker.ts";

const marker = (address: string) => ({ type: "custom", customType: REACHABILITY_MARKER_TYPE, data: { address } });

test("only a marker for this session's own address makes it reachable", () => {
  const entries = [{ type: "message" }, marker("parent-address")];
  assert.equal(hasAnyReachabilityMarker(entries), true);
  // A fork inherits the parent's marker but derives another address.
  assert.equal(hasReachabilityMarker(entries, "fork-address"), false);
  assert.equal(hasReachabilityMarker([...entries, marker("fork-address")], "fork-address"), true);
  assert.equal(hasAnyReachabilityMarker([{ type: "message" }]), false);
});
