/**
 * A session listens only once its address may be known to someone: after the human asked for
 * it or the agent sent a peer message. The marker entry remembers that across resumes.
 * It stores the address it was written for, so a fork, which inherits the entries but derives
 * a different address, stays silent.
 */

export const REACHABILITY_MARKER_TYPE = "peer-address";

export interface ReachabilityMarker {
  address: string;
}

/** Minimal shape of pi session entries this rule reads. */
interface EntryLike {
  type: string;
  customType?: string;
  data?: unknown;
}

/**
 * Callers pass the whole session file (`getEntries()`), not the current branch, so
 * navigating to a branch from before the marker does not silence the session.
 */
export function hasReachabilityMarker(entries: readonly EntryLike[], address: string): boolean {
  return entries.some(
    (entry) =>
      entry.type === "custom" &&
      entry.customType === REACHABILITY_MARKER_TYPE &&
      (entry.data as Partial<ReachabilityMarker> | undefined)?.address === address,
  );
}

/** Cheap pre-check that needs no key material: without any marker the session never listened. */
export function hasAnyReachabilityMarker(entries: readonly EntryLike[]): boolean {
  return entries.some((entry) => entry.type === "custom" && entry.customType === REACHABILITY_MARKER_TYPE);
}
