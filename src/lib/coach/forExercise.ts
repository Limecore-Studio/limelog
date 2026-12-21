// v2 Coach (limelog#256): everything the Workout page needs for one exercise.

import type { SessionLog } from '@/types/logging';
import type { Exercise } from '@/types/program';
import { exerciseSessions } from './history';
import { detectPlateau, type Plateau } from './plateau';
import { parseRepRange, suggestNext, type Suggestion } from './progression';

export interface CoachResult {
  /** Next session's weight and reps, with its reason. */
  suggestion: Suggestion | null;
  /** Set when the lift has stalled: the deload recipe replaces the suggestion. */
  plateau: Plateau | null;
}

export function coachFor(
  logs: readonly SessionLog[],
  exercise: Pick<Exercise, 'id' | 'equipment'> & Partial<Pick<Exercise, 'movementPattern'>>,
  planned: { targetReps?: string; targetSets?: number; targetRpe?: number } | null,
  unit: 'kg' | 'lb',
  today: string,
): CoachResult | null {
  const sessions = exerciseSessions(logs, exercise.id);
  if (sessions.length === 0) return null;
  const plannedSets = planned?.targetSets && planned.targetSets > 0 ? planned.targetSets : null;
  const range = parseRepRange(planned?.targetReps);
  const plateau = detectPlateau(sessions, { equipment: exercise.equipment, unit, plannedSets, range, today });
  const suggestion = suggestNext({
    sessions,
    range,
    plannedSets,
    targetRpe: planned?.targetRpe,
    pattern: exercise.movementPattern,
    equipment: exercise.equipment,
    unit,
    today,
  });
  return suggestion || plateau ? { suggestion, plateau } : null;
}
