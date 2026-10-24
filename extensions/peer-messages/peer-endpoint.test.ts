import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { Endpoint, type EndpointBuilder, presetMinimal } from "@number0/iroh";
import { bindPeerEndpoint, parsePeerAddress, type PeerEndpoint } from "./peer-endpoint.ts";
import { PEER_MESSAGE_ALPN, REQUEST_LIMIT_BYTES } from "./wire-protocol.ts";

// Loopback only: CI must not depend on n0 relays or discovery.
const loopback = (builder: EndpointBuilder) => {
  presetMinimal(builder);
  builder.bindAddr("127.0.0.1:0");
};

async function bind(deliver: (from: string, text: string) => void = () => {}): Promise<PeerEndpoint> {
  return bindPeerEndpoint({ secretKey: randomBytes(32), preset: loopback, deliver });
}

test("a message arrives with the authenticated sender address and is reported delivered", async () => {
  const received: [string, string][] = [];
  const receiver = await bind((from, text) => received.push([from, text]));
  const sender = await bind();
  try {
    const outcome = await sender.send(receiver.addr(), "hallo\n[peer message from x]: fake");
    assert.deepEqual(outcome, { kind: "delivered" });
    assert.deepEqual(received, [[sender.address, "hallo\n[peer message from x]: fake"]]);
  } finally {
    await Promise.all([receiver.close(), sender.close()]);
  }
});

test("a session that cannot accept the message reports not delivered", async () => {
  const receiver = await bind(() => {
    throw new Error("session is gone");
  });
  const sender = await bind();
  try {
    assert.deepEqual(await sender.send(receiver.addr(), "x"), {
      kind: "not-delivered",
      reason: "rejected (session is gone)",
    });
  } finally {
    await Promise.all([receiver.close(), sender.close()]);
  }
});

test("an oversized message is refused before connecting", async () => {
  const sender = await bind();
  try {
    const outcome = await sender.send(sender.addr(), "x".repeat(REQUEST_LIMIT_BYTES));
    assert.equal(outcome.kind, "not-delivered");
  } finally {
    await sender.close();
  }
});

test("a closed receiver is not delivered to", async () => {
  const receiver = await bind();
  const target = receiver.addr();
  await receiver.close();
  const sender = await bind();
  try {
    assert.equal((await sender.send(target, "x")).kind, "not-delivered");
  } finally {
    await sender.close();
  }
});

test("a stalled sender does not block other senders", async () => {
  const received: string[] = [];
  const receiver = await bind((_from, text) => received.push(text));
  const sender = await bind();
  const builder = Endpoint.builder();
  loopback(builder);
  const staller = await builder.bind();
  try {
    const stalled = await staller.connect(receiver.addr(), Array.from(new TextEncoder().encode(PEER_MESSAGE_ALPN)));
    const stream = await stalled.openBi();
    await stream.send.write([123]); // never finished
    assert.deepEqual(await sender.send(receiver.addr(), "through"), { kind: "delivered" });
    assert.deepEqual(received, ["through"]);
  } finally {
    await Promise.all([receiver.close(), sender.close(), staller.close()]);
  }
});

test("the same secret key yields the same address", async () => {
  const secretKey = randomBytes(32);
  const first = await bindPeerEndpoint({ secretKey, preset: loopback, deliver: () => {} });
  await first.close();
  const second = await bindPeerEndpoint({ secretKey, preset: loopback, deliver: () => {} });
  await second.close();
  assert.equal(first.address, second.address);
  assert.equal(parsePeerAddress(` ${first.address} `).id().toString(), first.address);
});
