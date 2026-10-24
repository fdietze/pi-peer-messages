import { hkdfSync } from "node:crypto";

/** The parts of pi's `SessionHeader` that identify one session across resumes. */
export interface SessionIdentity {
  id: string;
  /** Fixed when the session is created (new, fork, clone) and kept on resume. */
  timestamp: string;
}

/**
 * Derive a session's 32-byte iroh secret key from the master key.
 *
 * The session id alone is not unique (`pi --session-id X` creates a new session with id X in
 * any project without one), so the creation timestamp is part of the identity. Deriving instead
 * of storing makes "same session → same address, new session → new address" true by
 * construction, with one secret file in total (Correctness by Construction, KISS).
 * JSON encoding keeps the (id, timestamp) pair unambiguous for arbitrary id strings.
 */
export function deriveSessionSecretKey(masterKey: Uint8Array, session: SessionIdentity): Uint8Array {
  const info = `pi-peer-messages/v0 ${JSON.stringify([session.id, session.timestamp])}`;
  return new Uint8Array(hkdfSync("sha256", masterKey, new Uint8Array(0), info, 32));
}
