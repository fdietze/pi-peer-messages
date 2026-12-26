/**
 * pi entry point and imperative shell: one peer endpoint per pi session, bound lazily.
 * The design and its rationale are in DESIGN.md.
 */
import * as path from "node:path";
import {
  copyToClipboard,
  defineTool,
  type ExtensionAPI,
  getAgentDir,
  type SessionManager,
} from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { presetN0 } from "@number0/iroh";
import { Type } from "typebox";
import { loadOrCreateMasterKey, readMasterKey } from "./master-key.ts";
import { bindPeerEndpoint, type PeerEndpoint, peerAddressOf } from "./peer-endpoint.ts";
import { PEER_MESSAGE_CUSTOM_TYPE, toPeerCustomMessage } from "./peer-message.ts";
import { renderPeerMessage } from "./peer-message-renderer.ts";
import {
  hasAnyReachabilityMarker,
  hasReachabilityMarker,
  REACHABILITY_MARKER_TYPE,
  type ReachabilityMarker,
} from "./reachability-marker.ts";
import { parsePeerTargets, sendToPeers } from "./send-to-peers.ts";
import { terminalSafe } from "./terminal-safe.ts";
import { deriveSessionSecretKey, type SessionIdentity } from "./session-secret-key.ts";

type Entries = Pick<SessionManager, "getEntries">;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function masterKeyFile(): string {
  return path.join(getAgentDir(), "pi-peer-messages", "master.key");
}

export default function peerMessages(pi: ExtensionAPI) {
  // Session-scoped state lives in this closure, not on globalThis: pi-actor-subagents children
  // share the process, and each child session must own only its own endpoint.
  let session: SessionIdentity | undefined;
  // Single-flight: pi runs tools in parallel, so concurrent callers share one pending bind and
  // a session never holds two endpoints with the same key.
  let endpoint: Promise<PeerEndpoint> | undefined;
  let closed = true;

  function reachable(entries: Entries): Promise<PeerEndpoint> {
    if (closed || !session) return Promise.reject(new Error("this session is not running"));
    if (endpoint) return endpoint;
    const identity = session;
    const pending = (async () => {
      const secretKey = deriveSessionSecretKey(loadOrCreateMasterKey(masterKeyFile()), identity);
      const bound = await bindPeerEndpoint({ secretKey, preset: presetN0, deliver });
      // Remember reachability only once it is real, and only once per address.
      if (!closed && !hasReachabilityMarker(entries.getEntries(), bound.address)) {
        pi.appendEntry<ReachabilityMarker>(REACHABILITY_MARKER_TYPE, { address: bound.address });
      }
      return bound;
    })();
    endpoint = pending;
    // A failed bind must not stick: the next caller tries again.
    pending.catch(() => {
      if (endpoint === pending) endpoint = undefined;
    });
    return pending;
  }

  function deliver(from: string, text: string): void {
    if (closed) throw new Error("the receiving session has ended");
    // Same delivery as pi-actor-subagents messages: start a turn when idle, steer when busy.
    // Throws synchronously on a stale runtime, which the endpoint reports as not delivered.
    pi.sendMessage(toPeerCustomMessage({ from, text }), { triggerTurn: true, deliverAs: "steer" });
  }

  pi.registerMessageRenderer(PEER_MESSAGE_CUSTOM_TYPE, renderPeerMessage);

  pi.on("session_start", async (_event, ctx) => {
    closed = false;
    endpoint = undefined;
    const header = ctx.sessionManager.getHeader();
    session = header ? { id: header.id, timestamp: header.timestamp } : undefined;
    const entries = ctx.sessionManager.getEntries();
    // Most sessions were never reachable: decide that without touching key material.
    if (!session || !hasAnyReachabilityMarker(entries)) return;
    const masterKey = readMasterKey(masterKeyFile());
    if (!masterKey) return;
    if (!hasReachabilityMarker(entries, peerAddressOf(deriveSessionSecretKey(masterKey, session)))) return;
    // Resume listening in the background; the bind itself is fast, going online is not awaited.
    reachable(ctx.sessionManager).catch((error) =>
      ctx.ui.notify(`pi-peer-messages: could not listen: ${errorMessage(error)}`, "warning"),
    );
  });

  pi.on("session_shutdown", async () => {
    closed = true;
    const pending = endpoint;
    endpoint = undefined;
    // Await a bind still in flight so it cannot outlive the session with its key.
    const bound = await pending?.catch(() => undefined);
    await bound?.close();
  });

  pi.registerTool(
    defineTool({
      name: "send_peer_message",
      label: "Send Peer Message",
      description:
        "Send a text message to one or more other pi agent sessions, identified by their peer addresses. " +
        "Every address is an independent delivery with its own result line. " +
        "Addresses come from the user or from a received '[peer message from <address>]' header. " +
        "Sending also lets that session reply to you. " +
        "Result: 'delivered' means the receiving session accepted it, not that it was read or answered; " +
        "'not delivered' means it did not arrive; 'unknown' means it may have arrived, so a retry can duplicate it. " +
        "Replies arrive later as peer messages: end your turn instead of waiting.",
      parameters: Type.Object({
        addresses: Type.Array(Type.String(), {
          minItems: 1,
          description: "Peer addresses of the receiving sessions",
        }),
        text: Type.String({ description: "Message text" }),
      }),
      renderCall: (args, theme) =>
        new Text(
          // The model may echo peer-controlled text here, so it is sanitized like received text.
          `${theme.fg("toolTitle", theme.bold("send_peer_message"))} ${theme.fg("dim", terminalSafe((args.addresses ?? []).join(" ")))}\n` +
            theme.fg("toolOutput", terminalSafe(args.text ?? "")),
          0,
          0,
        ),
      execute: async (_toolCallId, args, _signal, _onUpdate, ctx) => {
        const targets = parsePeerTargets(args.addresses);
        let self: PeerEndpoint;
        try {
          self = await reachable(ctx.sessionManager);
        } catch (error) {
          throw new Error(`not delivered: ${errorMessage(error)}`);
        }
        const report = await sendToPeers(self, targets, args.text);
        if (!report.allDelivered) throw new Error(report.text);
        return { content: [{ type: "text", text: report.text }], details: {} };
      },
    }),
  );

  pi.registerCommand("peer-address", {
    description: "Make this session reachable and show its peer address",
    handler: async (_args, ctx) => {
      try {
        const self = await reachable(ctx.sessionManager);
        ctx.ui.notify(`Peer address of this session: ${self.address}`, "info");
      } catch (error) {
        ctx.ui.notify(`pi-peer-messages: ${errorMessage(error)}`, "error");
      }
    },
  });

  pi.registerCommand("peer-address-copy", {
    description: "Make this session reachable and copy its peer address to the clipboard",
    handler: async (_args, ctx) => {
      let self: PeerEndpoint;
      try {
        self = await reachable(ctx.sessionManager);
      } catch (error) {
        ctx.ui.notify(`pi-peer-messages: ${errorMessage(error)}`, "error");
        return;
      }
      // Both outcomes show the address, so it can always be copied by hand: over SSH pi copies
      // via OSC 52, which a terminal may ignore without any error.
      try {
        await copyToClipboard(self.address);
        ctx.ui.notify(`Copied peer address of this session: ${self.address}`, "info");
      } catch (error) {
        ctx.ui.notify(`${errorMessage(error)}. Peer address of this session: ${self.address}`, "warning");
      }
    },
  });
}
