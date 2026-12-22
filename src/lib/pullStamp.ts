// limelog#352 — when the whole workout history was last fetched. A live channel
// that comes back right after does not download it all again; a hint from
// another device still pulls at once.

const RECENT_MS = 5 * 60_000;
let last: { userId: string; at: number } | null = null;

export function markPulled(userId: string): void {
  last = { userId, at: Date.now() };
}

export function pulledRecently(userId: string): boolean {
  return last !== null && last.userId === userId && Date.now() - last.at < RECENT_MS;
}
