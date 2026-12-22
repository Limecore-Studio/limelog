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

/**
 * limelog#320 — the history of one planned slot, for what is offered in it
 * (LAST, the ghost weights, Coach). With the exercise planned once, all of it.
 * Planned twice, each slot sees its own sets; a workout logged before sets
 * carried their slot is split in planned order. With nothing of its own yet,
 * the slot sees everything.
 */
export function slotHistory(
  logs: readonly SessionLog[],
  slots: readonly SessionExercise[],
  se: SessionExercise,
  exerciseId: string,
): readonly SessionLog[] {
  const same = [...slots].sort((a, b) => a.orderIndex - b.orderIndex).filter((s) => s.exerciseId === se.exerciseId);
  if (same.length < 2) return logs;
  const before = same.slice(0, same.findIndex((s) => s.id === se.id)).reduce((n, s) => n + s.targetSets, 0);
  const own = logs.map((l) => {
    const sets = l.sets.filter((s) => s.exerciseId === exerciseId);
    let mine = sets.filter((s) => s.slotId === se.id);
    if (mine.length === 0 && l.sessionTemplateId === se.sessionId && !sets.some((s) => same.some((x) => x.id === s.slotId))) {
      const end = same[same.length - 1].id === se.id ? undefined : before + se.targetSets;
      mine = [...sets].sort((a, b) => a.setNumber - b.setNumber).slice(before, end);
    }
    return { ...l, sets: mine };
  });
  return own.some((l) => l.sets.length > 0) ? own : logs;
}

/** The number for a new set: unique per exercise, across its slots and after
 *  deletions. */
export function nextSetNumber(sets: readonly SetLog[], exerciseId: string): number {
  return sets.reduce((max, s) => (s.exerciseId === exerciseId ? Math.max(max, s.setNumber) : max), 0) + 1;
}
