import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { peerAddressOf } from "./peer-endpoint.ts";
import type { SendOutcome } from "./send-outcome.ts";
import { parsePeerTargets, sendToPeers } from "./send-to-peers.ts";

const newAddress = () => peerAddressOf(randomBytes(32));

function fakeSelf(outcomeFor: (address: string) => SendOutcome) {
  const sent: string[] = [];
  return {
    sent,
    self: {
      send: async (target: { id(): { toString(): string } }) => {
        const address = target.id().toString();
        sent.push(address);
        return outcomeFor(address);
      },
    },
  };
}

test("every peer gets its own outcome line and duplicates are sent once", async () => {
  const [a, b] = [newAddress(), newAddress()];
  const { self, sent } = fakeSelf((address) =>
    address === b ? { kind: "not-delivered", reason: "connect failed" } : { kind: "delivered" },
  );
  const report = await sendToPeers(self as never, parsePeerTargets([a, ` ${b} `, a]), "hi");
  assert.deepEqual(sent.sort(), [a, b].sort());
  assert.equal(report.text, `${a}: delivered\n${b}: not delivered: connect failed`);
  assert.equal(report.allDelivered, false);
});

test("an invalid address rejects the whole batch", () => {
  const { sent } = fakeSelf(() => ({ kind: "delivered" }));
  assert.throws(() => parsePeerTargets([newAddress(), "nope"]), /not delivered: 'nope' is not a peer address/);
  assert.deepEqual(sent, []);
});

test("all delivered is reported as such", async () => {
  const { self } = fakeSelf(() => ({ kind: "delivered" }));
  assert.equal((await sendToPeers(self as never, parsePeerTargets([newAddress(), newAddress()]), "hi")).allDelivered, true);
});
