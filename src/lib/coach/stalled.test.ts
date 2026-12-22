import { expect, it } from 'vitest';
import type { SessionLog } from '@/types/logging';
import type { Exercise, Program } from '@/types/program';
import { stalledLifts } from './stalled';

// limelog#352: a lift planned 5×5 on one day and 3×10 on another. The deload
// follows the day it was last done, not the first day in the phase.
const squat = { id: 'sq', name: 'Back Squat', equipment: 'barbell' } as Exercise;
const day = (id: string, orderIndex: number, targetSets: number, targetReps: string) => ({
  id, programId: 'p', phaseId: 'ph', name: id, orderIndex,
  exercises: [{ id: `${id}-se`, sessionId: id, exerciseId: 'sq', orderIndex: 0, targetSets, targetReps }],
});
const program = {
  id: 'p', name: 'P', status: 'active',
  phases: [{ id: 'ph', programId: 'p', name: 'Ph', type: 'accumulation', orderIndex: 0, weekStart: 1, weekEnd: 12 }],
  sessions: [day('a', 0, 5, '5'), day('b', 1, 3, '10')],
} as unknown as Program;

const logs = (lastDay: 'a' | 'b'): SessionLog[] => Array.from({ length: 8 }, (_, i) => {
  const at = new Date(Date.UTC(2026, 10, 1 + i * 7, 12)).toISOString();
  const template = i === 7 ? lastDay : 'a';
  return {
    id: `l${i}`, sessionTemplateId: template, programId: 'p', loggedAt: at, finalizedAt: at, perceivedFatigue: null,
    sets: [1, 2, 3].map((n) => ({
      id: `l${i}-${n}`, sessionLogId: `l${i}`, exerciseId: 'sq', setNumber: n, weightKg: 100, reps: 5, rpe: null, completed: true,
    })),
  };
});

const sets = (last: 'a' | 'b') =>
  stalledLifts(logs(last), [squat], [program], 'kg', '2026-12-22').map((s) => [s.plateau.deload.sets, s.plateau.deload.reps]);

it('plans the deload as the day the lift was last done', () => {
  expect(sets('a')).toEqual([[3, 5]]);
  expect(sets('b')).toEqual([[2, 10]]);
});
