import type { MessageRenderer } from "@earendil-works/pi-coding-agent";
import { Box, Text } from "@earendil-works/pi-tui";
import { parsePeerMessageDetails } from "./peer-message.ts";
import { terminalSafe } from "./terminal-safe.ts";

/** Show the sender address as a label and the text verbatim, not the JSON-escaped model form. */
export const renderPeerMessage: MessageRenderer = (message, options, theme) => {
  const details = parsePeerMessageDetails(message.details);
  const label = details ? `peer message from ${terminalSafe(details.from)}` : "peer message";
  // Peer-controlled text: sanitized so it cannot drive the terminal or fake pi's UI.
  const body = terminalSafe(details ? details.text : typeof message.content === "string" ? message.content : "");
  const box = new Box(options.outputPad, 1, (text) => theme.bg("customMessageBg", text));
  box.addChild(new Text(theme.fg("customMessageLabel", theme.bold(label)), 0, 0));
  box.addChild(new Text(body, 0, 0));
  return box;
};
