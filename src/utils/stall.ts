import type { SessionLog, SetLog, StallFlag } from '@/types/logging';

/** The finished workouts of the current plateau of an exercise, newest first,
 *  or null when it is not stalled: `stalledSessions` workouts in a row (Settings
 *  > Training > Stall count) whose top weight did not beat the one before.
 *
 *  v1.18.1 (LimeLog#75): finished workouts and completed sets only. */
export function plateauLogs(logs: SessionLog[], exerciseId: string, stalledSessions: number): SessionLog[] | null {
  const counts = (s: SetLog) => s.exerciseId === exerciseId && s.completed && s.weightKg !== null;
  const need = Math.max(1, Math.round(stalledSessions)) + 1; // the workout to beat, then the stalled ones
  const finished = logs.filter((l) => l.finalizedAt && l.sets.some(counts));
  if (finished.length < need) return null;
  if (finished.reduce((n, l) => n + l.sets.filter(counts).length, 0) < need * 3) return null;
  const recent = finished
    .sort((a, b) => new Date(b.loggedAt).getTime() - new Date(a.loggedAt).getTime())
    .slice(0, need);
  const top = recent.map((l) => Math.max(...l.sets.filter(counts).map((s) => s.weightKg!)));
  return top.every((w, i) => i === top.length - 1 || w <= top[i + 1]) ? recent : null;
}

/** The flags to show: open, and still true. A lift that has moved on, or whose
 *  flat workouts were undone or discarded, is no longer stalled. */
export function openStalls(flags: StallFlag[], logs: SessionLog[], stalledSessions: number): StallFlag[] {
  return flags.filter((f) => !f.resolved && plateauLogs(logs, f.exerciseId, stalledSessions) !== null);
}
