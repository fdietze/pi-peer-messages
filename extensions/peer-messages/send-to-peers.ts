import type { EndpointAddr } from "@number0/iroh";
import { type PeerEndpoint, parsePeerAddress } from "./peer-endpoint.ts";
import { formatSendOutcome } from "./send-outcome.ts";

export interface PeerTarget {
  address: string;
  target: EndpointAddr;
}

export interface PeerSendReport {
  /** One line per target: `<address>: delivered | not delivered: … | unknown: …`. */
  text: string;
  allDelivered: boolean;
}

/**
 * Parse, Don't Validate: all addresses are parsed before the endpoint is bound or anything is
 * sent, so one invalid address sends nothing and throws `not delivered: …`.
 * Duplicates are dropped; they would deliver the same message twice.
 */
export function parsePeerTargets(addresses: readonly string[]): PeerTarget[] {
  return [...new Set(addresses.map((address) => address.trim()))].map((address) => {
    try {
      return { address, target: parsePeerAddress(address) };
    } catch {
      throw new Error(`not delivered: '${address}' is not a peer address`);
    }
  });
}

/**
 * Send one text to several peers as independent deliveries (no group atomicity: each peer has its
 * own outcome, so the sender knows exactly whom to retry).
 */
export async function sendToPeers(
  self: Pick<PeerEndpoint, "send">,
  targets: readonly PeerTarget[],
  text: string,
): Promise<PeerSendReport> {
  // Parallel: every send has its own deadline, so one stalled peer does not delay the others.
  const outcomes = await Promise.all(targets.map(({ target }) => self.send(target, text)));
  return {
    text: targets.map(({ address }, i) => `${address}: ${formatSendOutcome(outcomes[i])}`).join("\n"),
    allDelivered: outcomes.every((outcome) => outcome.kind === "delivered"),
  };
}
