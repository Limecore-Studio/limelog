// limelog#296 — sets belong to their planned slot, not to the exercise: the
// same exercise can be planned twice in one workout. `SetLog.slotId` is the
// SessionExercise id the set was logged under. It stays on the device (the
// push maps set fields one by one), so no sync or schema change.
import type { SessionExercise } from '@/types/program';
import type { SessionLog, SetLog } from '@/types/logging';
import { effectiveExerciseId } from '@/lib/exerciseSwap';

/**
 * The sets of one planned slot, in set order. A set with no slot (logged by an
 * older build, or recovered from the cloud) or with a slot that no longer has
 * this exercise counts for the first slot that does.
 */
export function slotSets(
  log: Pick<SessionLog, 'sets' | 'exerciseSwaps'>,
  slots: readonly SessionExercise[],
  se: SessionExercise,
): SetLog[] {
  const exerciseId = effectiveExerciseId(log, se);
  const same = [...slots]
    .sort((a, b) => a.orderIndex - b.orderIndex)
    .filter((s) => effectiveExerciseId(log, s) === exerciseId);
  const first = same[0]?.id;
  return log.sets
    .filter((s) => {
      if (s.exerciseId !== exerciseId) return false;
      const owner = same.some((x) => x.id === s.slotId) ? s.slotId : first;
      return owner === se.id;
    })
    .sort((a, b) => a.setNumber - b.setNumber);
}

/** The number for a new set: unique per exercise, across its slots and after
 *  deletions. */
export function nextSetNumber(sets: readonly SetLog[], exerciseId: string): number {
  return sets.reduce((max, s) => (s.exerciseId === exerciseId ? Math.max(max, s.setNumber) : max), 0) + 1;
}
