/**
 * Make untrusted peer text safe to draw in a terminal.
 *
 * Peers control message text and reply errors. pi-tui writes text verbatim, so escape
 * sequences (OSC 52 clipboard writes, window titles, cursor movement that fakes pi's own UI and
 * sender labels) would reach the receiver's terminal. Every C0 control except newline and tab,
 * DEL and every C1 control (the 8-bit escape introducers) becomes U+FFFD, which stays visible.
 */
export function terminalSafe(text: string): string {
  return text.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "\uFFFD");
}
