// limelog#337 (a break hidden by an unweighted session), #338 (deload phases)
// and the rest of #325 (a failed set dropped very far).
import { describe, expect, it } from 'vitest';
import type { SessionLog, SetLog } from '@/types/logging';
import type { Program, SessionExercise } from '@/types/program';
import { coachFor } from './forExercise';
import { deloadTemplates } from './history';
import { finishOffer } from '@/lib/finishProgression';

const day = (i: number) => new Date(Date.UTC(2026, 0, 5 + i, 12)).toISOString().slice(0, 10);
type Done = [weightKg: number | null, reps: number];
const three = (weightKg: number | null, reps = 5): Done[] => [[weightKg, reps], [weightKg, reps], [weightKg, reps]];

function log(i: number, sets: Done[], template = 's'): SessionLog {
  return {
    id: `log-${i}`, sessionTemplateId: template, programId: 'p', loggedAt: `${day(i)}T10:00:00`,
    finalizedAt: `${day(i)}T11:00:00`, perceivedFatigue: null,
    sets: sets.map(([weightKg, reps], k): SetLog => ({
      id: `${i}-${k}`, sessionLogId: `log-${i}`, exerciseId: 'x', setNumber: k + 1,
      weightKg, reps, rpe: null, completed: true,
    })),
  };
}
const bench = { id: 'x', name: 'Bench', equipment: 'barbell', movementPattern: 'push', primaryMuscle: 'Chest', isBilateral: true } as const;
const se: SessionExercise = { id: 'se', sessionId: 's', exerciseId: 'x', orderIndex: 0, targetSets: 3, targetReps: '5' };
const deloads = deloadTemplates([{
  phases: [{ id: 'normal', type: 'accumulation' }, { id: 'easy', type: 'deload' }],
  sessions: [{ id: 's', phaseId: 'normal' }, { id: 'd', phaseId: 'easy' }],
} as unknown as Program]);
const coach = (logs: SessionLog[], today: number) => coachFor(logs, bench, se, 'kg', day(today), deloads)!;
const next = (logs: SessionLog[], today: number) => {
  const s = coach(logs, today).suggestion!;
  return [s.reason.code, s.weightKg];
};

describe('a break followed by a session without a weight (limelog#337)', () => {
  const away = [log(0, three(100)), log(90, three(null))];

  it('starts lighter, as after any break', () => {
    expect(next(away, 92)).toEqual(['afterBreakUnlogged', 90]);
    expect(next(away, 120)).toEqual(['afterBreak', 90]);
    // And carries on from the lighter weight once one is logged.
    expect(next([...away, log(92, three(90))], 95)).toEqual(['hitTop', 92.5]);
  });
});

describe('sessions of a deload phase (limelog#338)', () => {
  const before = [log(0, three(100)), log(4, three(100))];
  const light = (k: number) => Array.from({ length: k }, (_, i) => log(7 + i * 3, three(70), 'd'));

  it.each([1, 2, 3, 8])('%i of them do not set the next weight', (k) => {
    expect(next([...before, ...light(k)], 7 + k * 3)).toEqual(['hitTop', 102.5]);
  });

  it('are no break, however long the phase', () => {
    expect(next([...before, ...light(12)], 43)).toEqual(['hitTop', 102.5]);
  });

  it('a log whose phase is not known is read as before', () => {
    expect(next([...before, ...[7, 10].map((d) => log(d, three(70), 'gone'))], 13)).toEqual(['hitTop', 72.5]);
  });

  it('start a stall count again, and no second deload is called for', () => {
    const stalled = [0, 4, 8, 12, 16, 20].map((d) => log(d, three(100, 4)));
    expect(coach(stalled, 22).plateau).not.toBeNull();
    const rested = [...stalled, log(24, three(70), 'd')];
    expect(coach(rested, 26).plateau).toBeNull();
    expect(coach([...rested, log(28, three(100, 4))], 30).plateau).toBeNull();
  });
});

describe('a failed set dropped very far (the rest of limelog#325)', () => {
  const offer = (sets: Done[]) => finishOffer(log(0, sets), [], [se], se, bench, 'kg');

  it('gets no offer of more weight', () => {
    expect(offer([[100, 5], [100, 5], [50, 2]])).toBeNull();
    expect(next([log(0, [[100, 5], [100, 5], [50, 2]])], 3)).toEqual(['finishSets', 100]);
  });

  it.each<[string, Done[]]>([
    ['a light back-off that reaches the reps', [[100, 5], [100, 5], [50, 8]]],
    ['warm-ups before the top weight', [[40, 3], [50, 2], [100, 5]]],
    ['a short light set after the planned ones', [[100, 5], [100, 5], [100, 5], [40, 2]]],
  ])('still offers after %s', (_, sets) => {
    expect(offer(sets)).not.toBeNull();
  });
});
