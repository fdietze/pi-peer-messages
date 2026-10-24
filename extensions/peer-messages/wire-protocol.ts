/**
 * The peer message wire format: one QUIC connection carries one bidirectional stream; the
 * sender writes a request and finishes, the receiver answers with one reply and finishes.
 * Pure encode/parse only; peer-endpoint.ts does the I/O.
 */

import { terminalSafe } from "./terminal-safe.ts";

/** The version lives in the ALPN, so incompatible peers fail the TLS handshake. */
export const PEER_MESSAGE_ALPN = "pi-peer-message/0";

/** Bounds what a peer can push into a session's context and memory. */
export const REQUEST_LIMIT_BYTES = 64 * 1024;
export const REPLY_LIMIT_BYTES = 4 * 1024;

/** Per-connection deadline on both sides; the iroh binding has no read timeout of its own. */
export const CONNECTION_DEADLINE_MS = 10_000;

export interface PeerRequest {
  text: string;
}

export type PeerReply = { ok: true } | { ok: false; error: string };

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export function encodeRequest(request: PeerRequest): Uint8Array {
  return encoder.encode(JSON.stringify({ text: request.text }));
}

export function encodeReply(reply: PeerReply): Uint8Array {
  return encoder.encode(JSON.stringify(reply));
}

function parseJson(bytes: Uint8Array): unknown {
  return JSON.parse(decoder.decode(bytes));
}

/** Parse untrusted request bytes; throws with a reason the sender may see. */
export function parseRequest(bytes: Uint8Array): PeerRequest {
  const value = parseJson(bytes);
  if (!value || typeof value !== "object" || typeof (value as { text?: unknown }).text !== "string") {
    throw new Error("request must be a JSON object with a string 'text'");
  }
  return { text: (value as { text: string }).text };
}

/** Longest peer-supplied error kept; it ends up in the sender's tool result. */
const REPLY_ERROR_MAX_CHARS = 200;

/** Parse untrusted reply bytes. The error is peer-controlled, so it is bounded and sanitized. */
export function parseReply(bytes: Uint8Array): PeerReply {
  const value = parseJson(bytes) as { ok?: unknown; error?: unknown } | null;
  if (value?.ok === true) return { ok: true };
  if (value?.ok === false && typeof value.error === "string") {
    return { ok: false, error: terminalSafe(value.error.slice(0, REPLY_ERROR_MAX_CHARS)) };
  }
  throw new Error("malformed reply");
}
