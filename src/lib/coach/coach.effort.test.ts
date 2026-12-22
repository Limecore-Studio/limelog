// limelog#318 (planned RPE) and the lighter last set that missed its reps,
// followed over many sessions as coach.simulation.test.ts does.
import { describe, expect, it } from 'vitest';
import type { SessionLog, SetLog } from '@/types/logging';
import { coachFor } from './forExercise';
import { finishOffer } from '@/lib/finishProgression';

const day = (i: number) => new Date(Date.UTC(2025, 0, 6 + i, 12)).toISOString().slice(0, 10);
type Done = [weightKg: number | null, reps: number, rpe?: number];

function log(i: number, sets: Done[]): SessionLog {
  return {
    id: `log-${i}`, sessionTemplateId: 's', programId: 'p', loggedAt: `${day(i)}T10:00:00`,
    finalizedAt: `${day(i)}T11:00:00`, perceivedFatigue: null,
    sets: sets.map(([weightKg, reps, rpe], k): SetLog => ({
      id: `${i}-${k}`, sessionLogId: `log-${i}`, exerciseId: 'x', setNumber: k + 1,
      weightKg, reps, rpe: rpe ?? null, completed: true,
    })),
  };
}
const bar = { id: 'x', name: 'Bench', equipment: 'barbell', movementPattern: 'push', primaryMuscle: 'Chest', isBilateral: true } as const;

describe('a lifter who hits the planned RPE (limelog#318)', () => {
  it.each([[8, 8], [8, 7.5], [7, 7], [6, 6]])('target %f, logged %f: gets heavier every session', (targetRpe, rpe) => {
    const logs = [log(0, [[100, 5, rpe], [100, 5, rpe], [100, 5, rpe]])];
    let weight = 100;
    for (let n = 1; n <= 13; n++) {
      const c = coachFor(logs, bar, { targetReps: '5', targetSets: 3, targetRpe }, 'kg', day(n * 4))!;
      expect(c.plateau, `session ${n}`).toBeNull();
      expect(c.suggestion!.reason.code, `session ${n}`).toBe('hitTop');
      expect(c.suggestion!.weightKg!).toBeGreaterThan(weight);
      weight = c.suggestion!.weightKg!;
      logs.push(log(n * 4, [[weight, 5, rpe], [weight, 5, rpe], [weight, 5, rpe]]));
    }
  });

  it('over the planned RPE still repeats the weight, and quotes the hard set', () => {
    const logs = [log(0, [[100, 5, 7], [100, 5, 7], [100, 5, 8.5]])];
    const s = coachFor(logs, bar, { targetReps: '5', targetSets: 3, targetRpe: 8 }, 'kg', day(4))!.suggestion!;
    expect([s.reason.code, s.reason.data.rpe]).toEqual(['grind', 8.5]);
  });
});

describe('a lighter set that missed the reps', () => {
  const se = { id: 'se', sessionId: 's', exerciseId: 'x', orderIndex: 0, targetSets: 3, targetReps: '5' };
  const offer = (sets: Done[]) => finishOffer(log(0, sets), [], [se], se, bar, 'kg');

  it('gets no offer of more weight, and Coach says to finish the sets', () => {
    expect(offer([[100, 5], [100, 5], [80, 2]])).toBeNull();
    const s = coachFor([log(0, [[100, 5], [100, 5], [80, 2]])], bar, se, 'kg', day(4))!.suggestion!;
    expect([s.reason.code, s.weightKg, s.reason.data.lastSets]).toEqual(['finishSets', 100, 2]);
    // With no planned set count either.
    const free = coachFor([log(0, [[100, 5], [80, 2]])], bar, { targetReps: '5' }, 'kg', day(4))!.suggestion!;
    expect(free.reason.code).toBe('finishSets');
  });

  it.each<[string, Done[]]>([
    ['back-offs that reach the reps', [[100, 5], [80, 5], [80, 8]]],
    ['a ramp up with short sets', [[60, 3], [80, 2], [100, 5]]],
    ['an extra short set after the planned ones', [[100, 5], [100, 5], [100, 5], [80, 2]]],
  ])('still offers after %s', (_, sets) => {
    expect(offer(sets)).not.toBeNull();
  });
});
