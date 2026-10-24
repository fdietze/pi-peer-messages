/** The session-side form of a received peer message: a pi custom message. */

export const PEER_MESSAGE_CUSTOM_TYPE = "peer-message";

/** Structured provenance kept in pi's `details`; `from` is the transport-authenticated sender. */
export interface PeerMessageDetails {
  from: string;
  text: string;
}

export interface PeerCustomMessage {
  customType: typeof PEER_MESSAGE_CUSTOM_TYPE;
  content: string;
  display: true;
  details: PeerMessageDetails;
}

/**
 * The model only sees `content`, so provenance must be in the text. The message text is
 * embedded as a JSON string: it stays on one line and cannot fake a second
 * `[peer message from …]` header with another sender's address.
 */
export function toPeerCustomMessage(details: PeerMessageDetails): PeerCustomMessage {
  return {
    customType: PEER_MESSAGE_CUSTOM_TYPE,
    content: `[peer message from ${details.from}]: ${JSON.stringify(details.text)}`,
    display: true,
    details: { from: details.from, text: details.text },
  };
}

/** Parse persisted details at the display boundary instead of trusting session data. */
export function parsePeerMessageDetails(value: unknown): PeerMessageDetails | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { from, text } = value as { from?: unknown; text?: unknown };
  return typeof from === "string" && typeof text === "string" ? { from, text } : undefined;
}
