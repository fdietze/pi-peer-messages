/**
 * The iroh I/O of peer messages: bind an endpoint, accept inbound messages, send outbound ones.
 * Message semantics are in wire-protocol.ts; session delivery is the caller's `deliver`.
 */
import {
  type Connection,
  Endpoint,
  EndpointAddr,
  type EndpointBuilder,
  EndpointId,
  type Incoming,
  SecretKey,
} from "@number0/iroh";
import type { SendOutcome } from "./send-outcome.ts";
import {
  CONNECTION_DEADLINE_MS,
  encodeReply,
  encodeRequest,
  PEER_MESSAGE_ALPN,
  type PeerReply,
  parseReply,
  parseRequest,
  REPLY_LIMIT_BYTES,
  REQUEST_LIMIT_BYTES,
} from "./wire-protocol.ts";

/** Inbound connections handled at once; more are refused so a flood cannot grow memory. */
const MAX_INBOUND_CONNECTIONS = 16;
/** iroh's close can take seconds (relay and discovery teardown); quit must not wait on it. */
const CLOSE_CAP_MS = 2_000;

const ALPN = Array.from(new TextEncoder().encode(PEER_MESSAGE_ALPN));
const NO_REASON: number[] = [];

export interface PeerEndpoint {
  /** This endpoint's peer address (EndpointId, base32). */
  readonly address: string;
  /** The full dialing information, including direct addresses (used by tests on loopback). */
  addr(): EndpointAddr;
  send(target: EndpointAddr, text: string): Promise<SendOutcome>;
  /** Idempotent; resolves after at most ~2 s. */
  close(): Promise<void>;
}

export interface PeerEndpointOptions {
  secretKey: Uint8Array;
  /** Network preset, e.g. `presetN0` in production or a loopback-only preset in tests. */
  preset: (builder: EndpointBuilder) => void;
  /** Hand one received message to the session; throws if the session cannot accept it. */
  deliver: (from: string, text: string) => void;
}

/** Parse a peer address typed by a human or a model. Dialing by id relies on discovery. */
export function parsePeerAddress(address: string): EndpointAddr {
  return new EndpointAddr(EndpointId.fromString(address.trim()));
}

/** The peer address a secret key listens on, computed without binding anything. */
export function peerAddressOf(secretKey: Uint8Array): string {
  return SecretKey.fromBytes(Array.from(secretKey)).public().toString();
}

export async function bindPeerEndpoint(options: PeerEndpointOptions): Promise<PeerEndpoint> {
  const builder = Endpoint.builder();
  options.preset(builder);
  builder.secretKey(Array.from(options.secretKey));
  builder.alpns([ALPN]);
  const endpoint = await builder.bind();
  void acceptLoop(endpoint, options.deliver);

  let closing: Promise<void> | undefined;
  return {
    address: endpoint.id().toString(),
    addr: () => endpoint.addr(),
    send: (target, text) => send(endpoint, target, text),
    close: () => {
      closing ??= Promise.race([endpoint.close().catch(() => {}), sleep(CLOSE_CAP_MS)]);
      return closing;
    },
  };
}

async function acceptLoop(endpoint: Endpoint, deliver: PeerEndpointOptions["deliver"]): Promise<void> {
  let inFlight = 0;
  for (;;) {
    let incoming: Incoming | null;
    try {
      incoming = await endpoint.acceptNext();
    } catch {
      return; // The endpoint was closed.
    }
    if (!incoming) return;
    if (inFlight >= MAX_INBOUND_CONNECTIONS) {
      void incoming.refuse().catch(() => {});
      continue;
    }
    // Each connection runs on its own, so one slow peer cannot block the others.
    inFlight++;
    void receive(incoming, deliver)
      .catch(() => {})
      .finally(() => inFlight--);
  }
}

async function receive(incoming: Incoming, deliver: PeerEndpointOptions["deliver"]): Promise<void> {
  const connection = await withTimeout(
    incoming.accept().then((accepting) => accepting.connect()),
    CONNECTION_DEADLINE_MS,
    (late) => late.close(0n, NO_REASON),
  );
  const stopDeadline = closeAtDeadline(connection);
  try {
    // Exactly one stream per connection: the first one is the message.
    const stream = await connection.acceptBi();
    let reply: PeerReply;
    try {
      const request = parseRequest(Uint8Array.from(await stream.recv.readToEnd(REQUEST_LIMIT_BYTES)));
      deliver(connection.remoteId().toString(), request.text);
      reply = { ok: true };
    } catch (error) {
      reply = { ok: false, error: errorMessage(error) };
    }
    await stream.send.writeAll(Array.from(encodeReply(reply)));
    await stream.send.finish();
    // The sender closes after reading the reply; closing first could drop the unsent reply.
    await connection.closed();
  } finally {
    stopDeadline();
    connection.close(0n, NO_REASON);
  }
}

async function send(endpoint: Endpoint, target: EndpointAddr, text: string): Promise<SendOutcome> {
  const request = encodeRequest({ text });
  if (request.length > REQUEST_LIMIT_BYTES) {
    return { kind: "not-delivered", reason: `message exceeds ${REQUEST_LIMIT_BYTES} bytes` };
  }
  let connection: Connection;
  try {
    connection = await withTimeout(endpoint.connect(target, ALPN), CONNECTION_DEADLINE_MS, (late) =>
      late.close(0n, NO_REASON),
    );
  } catch (error) {
    return { kind: "not-delivered", reason: `unreachable (${errorMessage(error)})` };
  }
  let expired = false;
  const stopDeadline = closeAtDeadline(connection, () => (expired = true));
  // Once finish() starts, the receiver can read the whole request and deliver it, so a
  // failure from here on cannot be reported as "not delivered".
  let mayHaveArrived = false;
  try {
    const stream = await connection.openBi();
    await stream.send.writeAll(Array.from(request));
    mayHaveArrived = true;
    await stream.send.finish();
    const reply = parseReply(Uint8Array.from(await stream.recv.readToEnd(REPLY_LIMIT_BYTES)));
    return reply.ok ? { kind: "delivered" } : { kind: "not-delivered", reason: `rejected (${reply.error})` };
  } catch (error) {
    const reason = expired ? `no reply within ${CONNECTION_DEADLINE_MS} ms` : errorMessage(error);
    return mayHaveArrived ? { kind: "unknown", reason } : { kind: "not-delivered", reason };
  } finally {
    stopDeadline();
    connection.close(0n, NO_REASON);
  }
}

/** Close the connection at the deadline, which fails every pending read and write on it. */
function closeAtDeadline(connection: Connection, onExpire?: () => void): () => void {
  const timer = setTimeout(() => {
    onExpire?.();
    connection.close(1n, Array.from(new TextEncoder().encode("deadline")));
  }, CONNECTION_DEADLINE_MS);
  return () => clearTimeout(timer);
}

/** Reject after `ms`; a value that arrives later is handed to `onLate` for cleanup. */
function withTimeout<T>(promise: Promise<T>, ms: number, onLate: (value: T) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      settled = true;
      reject(new Error(`timeout after ${ms} ms`));
    }, ms);
    promise.then(
      (value) => {
        if (settled) return onLate(value);
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms).unref());
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
