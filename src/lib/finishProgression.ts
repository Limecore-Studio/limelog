// The "Ready to progress" offer on the finish screen (limelog#290, #291).
import type { SessionExercise } from '@/types/program';
import type { SessionLog, SetLog } from '@/types/logging';
import { slotSets } from '@/lib/slotSets';

export function parseRepCeiling(targetReps: string): number {
  const parts = targetReps.replace(/–/g, '-').split('-');
  return parseInt(parts[parts.length - 1], 10);
}

/**
 * The completed sets of a slot when it has earned more weight, else null:
 * every planned set done, each at the top of the rep range, and (with a target
 * RPE) each at least one point under it.
 */
export function earnedProgression(
  log: Pick<SessionLog, 'sets' | 'exerciseSwaps'>,
  slots: readonly SessionExercise[],
  se: SessionExercise,
): SetLog[] | null {
  // v1.15 Item 8 — a swapped slot never proposes a weight increase: the target
  // weight belongs to the programmed lift, and topping out on a lighter
  // substitute says nothing about it.
  if (log.exerciseSwaps?.[se.id]) return null;
  const done = slotSets(log, slots, se).filter((s) => s.completed);
  if (done.length === 0 || done.length < se.targetSets) return null;
  const ceiling = parseRepCeiling(se.targetReps);
  if (isNaN(ceiling)) return null;
  if (!done.every((s) => s.reps !== null && s.reps >= ceiling)) return null;
  if (se.targetRpe !== undefined && !done.every((s) => s.rpe === null || s.rpe <= se.targetRpe! - 1)) return null;
  return done;
}

/** The new target: the heaviest weight just lifted plus the increase. Null
 *  when nothing was weighed, as there is no load to add to. */
export function progressedWeightKg(done: readonly SetLog[], incrementKg: number): number | null {
  const top = done.reduce((max, s) => (s.weightKg != null && s.weightKg > max ? s.weightKg : max), 0);
  return top > 0 ? Math.round((top + incrementKg) * 100) / 100 : null;
}
