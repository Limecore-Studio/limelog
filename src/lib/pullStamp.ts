// limelog#352 — when the whole workout history was last fetched. A live channel
// that comes back right after waits out the rest of the window before it
// downloads it all again; a hint from another device still pulls at once.

const RECENT_MS = 5 * 60_000;
let last: { userId: string; at: number } | null = null;

export function markPulled(userId: string): void {
  last = { userId, at: Date.now() };
}

/** How long until this account may be pulled in full again; 0 when it may now. */
export function msUntilStale(userId: string): number {
  if (last === null || last.userId !== userId) return 0;
  return Math.max(0, last.at + RECENT_MS - Date.now());
}
