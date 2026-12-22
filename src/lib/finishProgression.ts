// The "Ready to progress" offer on the finish screen (limelog#290, #291). It
// is Coach's own verdict on the workout being finished, so the two cannot
// contradict each other: offered when every planned set is done and Coach's
// next suggestion would add weight, and at that weight. It is written over the
// slot's programmed weight, so it has to be above that (limelog#331).
import type { Exercise, SessionExercise } from '@/types/program';
import type { SessionLog } from '@/types/logging';
import { slotHistory, slotSets } from '@/lib/slotSets';
import { sessionMoment } from '@/lib/sessionMoment';
import { localDateKey } from '@/utils/localDate';
import { coachFor } from '@/lib/coach/forExercise';
import { parseRepRange } from '@/lib/coach/progression';

export function finishOffer(
  log: SessionLog,
  history: readonly SessionLog[],
  slots: readonly SessionExercise[],
  se: SessionExercise,
  exercise: Exercise,
  unit: 'kg' | 'lb',
  deloads?: ReadonlySet<string>,
): { increment: number; nextKg: number } | null {
  // v1.15 Item 8 — a swapped slot never proposes a weight increase: the target
  // weight belongs to the programmed lift, and topping out on a lighter
  // substitute says nothing about it.
  if (log.exerciseSwaps?.[se.id]) return null;
  if (!parseRepRange(se.targetReps)) return null;
  const done = slotSets(log, slots, se).filter((s) => s.completed);
  if (done.length === 0 || done.length < se.targetSets) return null;
  // Nothing weighed: no load to add to.
  const top = done.reduce((max, s) => (s.weightKg != null && s.weightKg > max ? s.weightKg : max), 0);
  if (top <= 0) return null;
  const finished: SessionLog = { ...log, sets: done, finalizedAt: log.finalizedAt ?? log.firstFinishedAt ?? new Date().toISOString() };
  const coach = coachFor(
    [...slotHistory(history.filter((l) => l.id !== log.id), slots, se, exercise.id), finished],
    exercise, se, unit, localDateKey(sessionMoment(finished)), deloads,
  );
  const next = coach && !coach.plateau ? coach.suggestion : null;
  if (next?.reason.code !== 'hitTop' || next.weightKg == null) return null;
  // The margin is for pounds stored as rounded kilograms.
  if (se.targetWeight != null && next.weightKg <= se.targetWeight + 0.1) return null;
  return { increment: next.reason.data.incKg!, nextKg: next.weightKg };
}
