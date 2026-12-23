import { describe, it, expect } from 'vitest';
import { finishOffer } from './finishProgression';
import type { Exercise, SessionExercise } from '@/types/program';
import type { SessionLog } from '@/types/logging';

// limelog#300 — an lb lifter's offer adds exactly what it says.
const LB = 0.45359237;

describe('the finish offer in pounds (limelog#300)', () => {
  it.each([['squat', 235], ['horizontal-push', 230]])('%s: 225 lb becomes %i lb', (movementPattern, next) => {
    const exercise = { id: 'ex', name: 'Lift', equipment: 'barbell', movementPattern } as unknown as Exercise;
    const se: SessionExercise = { id: 'se', sessionId: 's', exerciseId: 'ex', orderIndex: 0, targetSets: 3, targetReps: '5' };
    const sets = [1, 2, 3].map((n) => ({
      id: `s${n}`, sessionLogId: 'l', exerciseId: 'ex', setNumber: n, weightKg: 225 * LB, reps: 5, rpe: null, completed: true,
    }));
    const log: SessionLog = {
      id: 'l', sessionTemplateId: 's', programId: 'p', loggedAt: new Date().toISOString(), perceivedFatigue: null, sets,
    };
    const offer = finishOffer(log, [], [se], se, exercise, 'lb')!;
    expect(offer.nextKg / LB).toBeCloseTo(next, 6);
    expect(offer.increment / LB).toBeCloseTo(next - 225, 6);
  });
});
