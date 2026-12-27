// limelog#390, limelog#389: what Finish has to ask first. Only ticked sets are
// synced and counted, so a set typed but not ticked was left out without a
// word, and a workout with no ticked set was saved as an empty one.
import type { SessionLog, SetLog } from '@/types/logging';
import type { SessionExercise } from '@/types/program';
import { ghostWeightKg } from '@/lib/ghostSets';
import { resolveDone } from '@/lib/setCompletion';
import { slotSets } from '@/lib/slotSets';

/**
 * The sets with reps typed but not ticked, each with what its tick would have
 * logged: a weight left empty takes the value the row was showing. A set with
 * no reps is not one: a completed set always has reps (setCompletion.ts).
 */
export function untickedSets(
  log: SessionLog,
  exercises: SessionExercise[],
  lastSets: (seId: string) => readonly { weightKg: number | null }[] | undefined,
): { id: string; updates: Partial<SetLog> }[] {
  const weights = new Map<string, number | undefined>();
  for (const se of exercises) {
    slotSets(log, exercises, se).forEach((s, i) => weights.set(s.id, ghostWeightKg(i, se.targetWeight, lastSets(se.id))));
  }
  return log.sets.flatMap((s) => {
    if (s.completed || s.reps == null) return [];
    const done = resolveDone(s, undefined, weights.get(s.id));
    return done.ok ? [{ id: s.id, updates: { ...done.fill, completed: true } }] : [];
  });
}
