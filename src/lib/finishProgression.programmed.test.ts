// limelog#331 — the offer is written over the programmed weight, so it never
// lowers it.
import { describe, expect, it } from 'vitest';
import { finishOffer } from './finishProgression';
import type { Exercise, SessionExercise } from '@/types/program';
import type { SessionLog, SetLog } from '@/types/logging';

const LB = 0.45359237;
const bench = { id: 'x', name: 'Bench', equipment: 'barbell', movementPattern: 'push' } as unknown as Exercise;
const slot = (over: Partial<SessionExercise> = {}): SessionExercise => ({
  id: 'se', sessionId: 's', exerciseId: 'x', orderIndex: 0, targetSets: 3, targetReps: '5', ...over,
});

function log(daysAgo: number, weights: number[], se = 'se'): SessionLog {
  const at = new Date(Date.now() - daysAgo * 86_400_000).toISOString();
  return {
    id: `log-${daysAgo}`, sessionTemplateId: 's', programId: 'p', loggedAt: at,
    finalizedAt: daysAgo > 0 ? at : undefined, perceivedFatigue: null,
    sets: weights.map((weightKg, i): SetLog => ({
      id: `${daysAgo}-${se}-${i}`, sessionLogId: `log-${daysAgo}`, exerciseId: 'x', slotId: se, setNumber: i + 1,
      weightKg, reps: 5, rpe: null, completed: true,
    })),
  };
}
const offer = (
  now: SessionLog, se: SessionExercise, history: SessionLog[] = [], slots = [se], unit: 'kg' | 'lb' = 'kg',
) => finishOffer(now, history, slots, se, bench, unit)?.nextKg ?? null;

describe('the programmed weight and the finish offer (limelog#331)', () => {
  it.each<[string, number, number[], number | null]>([
    ['lighter than programmed', 120, [60, 100, 40], null],
    ['every set lighter', 100, [60, 60, 60], null],
    ['the offer equals the programmed weight', 102.5, [100, 100, 100], null],
    ['the offer is above it', 100, [100, 100, 100], 102.5],
    ['lifted more than programmed', 90, [100, 100, 100], 102.5],
  ])('%s', (_, targetWeight, weights, next) => {
    expect(offer(log(0, weights), slot({ targetWeight }))).toBe(next);
  });

  it('with no programmed weight it offers as before', () => {
    expect(offer(log(0, [100, 100, 100]), slot())).toBe(102.5);
  });

  it('counts pounds stored as rounded kilograms as equal', () => {
    const lifted = log(0, [225 * LB, 225 * LB, 225 * LB]);
    const stored = Math.round(230 * LB * 10) / 10; // 104.3 for 104.33
    expect(offer(lifted, slot({ targetWeight: stored }), [], undefined, 'lb')).toBeNull();
  });

  it('a lighter week in the same phase offers nothing', () => {
    const history = [14, 7].map((d) => log(d, [100, 100, 100]));
    for (const lifted of [90, 97.5]) {
      expect(offer(log(0, [lifted, lifted, lifted]), slot({ targetWeight: 100 }), history)).toBeNull();
    }
    // Coach's own deload, with no programmed weight: next is back up, no offer.
    expect(offer(log(0, [90, 90, 90]), slot(), history)).toBeNull();
  });

  describe('planned twice, each slot against its own programmed weight', () => {
    const heavy = slot({ id: 'heavy', targetWeight: 100 });
    const light = slot({ id: 'light', orderIndex: 1, targetWeight: 80 });
    const both = (a: number, b: number): SessionLog => ({
      ...log(0, [a, a, a], 'heavy'),
      sets: [...log(0, [a, a, a], 'heavy').sets, ...log(0, [b, b, b], 'light').sets.map((s) => ({ ...s, setNumber: s.setNumber + 3 }))],
    });

    it('offers the back-off slot its increase, below the heavy one as it is', () => {
      const done = both(100, 80);
      expect([offer(done, heavy, [], [heavy, light]), offer(done, light, [], [heavy, light])]).toEqual([102.5, 82.5]);
    });

    it('holds back only the slot that was done lighter', () => {
      const done = both(100, 70);
      expect([offer(done, heavy, [], [heavy, light]), offer(done, light, [], [heavy, light])]).toEqual([102.5, null]);
    });
  });
});
