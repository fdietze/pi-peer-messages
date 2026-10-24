/**
 * What a sender can honestly know about one peer message (The Map Is Not the Territory):
 * - delivered: the receiving pi session accepted it; it may still be queued, or its turn may fail.
 * - not-delivered: it certainly did not reach the receiving session.
 * - unknown: it was fully written but no reply came; the receiver may have delivered it.
 */
export type SendOutcome =
  | { kind: "delivered" }
  | { kind: "not-delivered"; reason: string }
  | { kind: "unknown"; reason: string };

export function formatSendOutcome(outcome: SendOutcome): string {
  switch (outcome.kind) {
    case "delivered":
      return "delivered";
    case "not-delivered":
      return `not delivered: ${outcome.reason}`;
    case "unknown":
      return `unknown: ${outcome.reason}`;
  }
}
