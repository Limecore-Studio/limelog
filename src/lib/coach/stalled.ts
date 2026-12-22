// The stalled lifts of the Progress tab's Coach (limelog#256).

import type { SessionLog } from '@/types/logging';
import type { Exercise, Program, SessionExercise } from '@/types/program';
import { phaseSessions, resolvePhase } from '@/lib/todaySessions';
import { sessionMoment } from '@/lib/sessionMoment';
import { slotHistory } from '@/lib/slotSets';
import { deloadTemplates, exerciseSessions, finishedStrength } from './history';
import { detectPlateau, type Plateau } from './plateau';
import { parseRepRange } from './progression';

export function stalledLifts(
  logs: readonly SessionLog[],
  exercises: readonly Exercise[],
  programs: Program[],
  unit: 'kg' | 'lb',
  today: string,
): { exercise: Exercise; plateau: Plateau }[] {
  const deloads = deloadTemplates(programs);
  const active = programs.find((p) => p.status === 'active');
  const days = phaseSessions(active, resolvePhase(active).current?.id);

  // limelog#352: each lift's own workouts, collected once, newest first, so a
  // long history is not read again for every exercise in the library.
  const byExercise = new Map<string, SessionLog[]>();
  const newest = finishedStrength(logs)
    .map((l) => ({ l, at: Date.parse(sessionMoment(l)) }))
    .sort((a, b) => b.at - a.at);
  for (const { l } of newest) {
    for (const id of new Set(l.sets.map((s) => s.exerciseId))) {
      const own = byExercise.get(id);
      if (own) own.push(l);
      else byExercise.set(id, [l]);
    }
  }

  const out: { exercise: Exercise; plateau: Plateau }[] = [];
  for (const exercise of exercises) {
    const own = byExercise.get(exercise.id);
    if (!own) continue;
    // limelog#352: the day the lift was last done says how it is planned;
    // another day may plan it differently. Else its first planned place.
    const planning = days.filter((d) => d.exercises.some((se) => se.exerciseId === exercise.id));
    const day = own.map((l) => planning.find((d) => d.id === l.sessionTemplateId)).find(Boolean) ?? planning[0];
    const slot: SessionExercise | undefined = [...(day?.exercises ?? [])]
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .find((se) => se.exerciseId === exercise.id);
    const history = day && slot ? slotHistory(own, day.exercises, slot, exercise.id) : own;
    // The planned sets and range, as the workout hint has them: without them
    // the two give different deload set counts.
    const plateau = detectPlateau(exerciseSessions(history, exercise.id, deloads), {
      equipment: exercise.equipment, unit, today,
      plannedSets: slot?.targetSets, range: parseRepRange(slot?.targetReps),
    });
    if (plateau) out.push({ exercise, plateau });
  }
  return out.sort((a, b) => b.plateau.sessions - a.plateau.sessions);
}
