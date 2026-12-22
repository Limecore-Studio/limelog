// limelog#321 (small squat/hinge lifts), #322 (sessions without a weight are
// still training), #323 (the set count written last).
import { describe, expect, it } from 'vitest';
import type { SessionLog, SetLog } from '@/types/logging';
import { BUILTIN_EXERCISES } from '@/data/builtinExercises';
import { coachFor } from './forExercise';
import { parseRepRange } from './progression';

const day = (i: number) => new Date(Date.UTC(2025, 0, 6 + i, 12)).toISOString().slice(0, 10);
function log(i: number, weightKg: number | null, reps: number): SessionLog {
  return {
    id: `log-${i}`, loggedAt: `${day(i)}T10:00:00`, finalizedAt: `${day(i)}T11:00:00`, perceivedFatigue: null,
    sets: [1, 2, 3].map((n): SetLog => ({
      id: `${i}-${n}`, sessionLogId: `log-${i}`, exerciseId: 'x', setNumber: n, weightKg, reps, rpe: null, completed: true,
    })),
  } as unknown as SessionLog;
}
const planned = { targetReps: '8-12', targetSets: 3 };

describe('the step for squats and hinges (limelog#321)', () => {
  const jump = (name: string, unit: 'kg' | 'lb' = 'kg') => {
    const e = BUILTIN_EXERCISES.find((x) => x.name === name)!;
    const s = coachFor([log(0, 40, 12)], { ...e, id: 'x' }, planned, unit, day(3))!.suggestion!;
    return Math.round((s.reason.data.incKg! / (unit === 'lb' ? 0.45359237 : 1)) * 10) / 10;
  };

  it.each([
    'Leg Extension', 'Single-Leg Extension', 'Leg Curl (Lying)', 'Leg Curl (Seated)', 'Single-Leg Leg Curl',
    'Calf Raise (Machine)', 'Seated Calf Raise', 'Weighted Back Extension',
  ])('%s takes the ordinary step', (name) => {
    expect([jump(name), jump(name, 'lb')]).toEqual([2.5, 5]);
  });

  it.each(['Back Squat', 'Leg Press', 'Hack Squat', 'Conventional Deadlift', 'Romanian Deadlift', 'Barbell Hip Thrust'])(
    '%s takes the double one', (name) => {
      expect([jump(name), jump(name, 'lb')]).toEqual([5, 10]);
    },
  );
});

describe('sessions logged without a weight are still training (limelog#322)', () => {
  const bar = { id: 'x', equipment: 'barbell' };

  it('is no break after one two days ago', () => {
    const logs = [log(0, 60, 8), log(18, null, 8), log(22, null, 8)];
    const s = coachFor(logs, bar, planned, 'kg', day(24))!.suggestion!;
    expect([s.reason.code, s.weightKg]).toEqual(['addRep', 60]);
  });

  it('a real break after them still is one', () => {
    const logs = [log(0, 60, 8), log(18, null, 8)];
    const s = coachFor(logs, bar, planned, 'kg', day(45))!.suggestion!;
    expect([s.reason.code, s.reason.data.days]).toEqual(['afterBreak', 27]);
  });

  it('does not restart or hide a stall', () => {
    const logs = [0, 7, 14, 21, 28].map((d) => log(d, 100, 8));
    logs.push(log(42, null, 8), log(56, 100, 8));
    expect(coachFor(logs, bar, planned, 'kg', day(60))!.plateau).not.toBeNull();
    // Unweighted sessions since keep it in training.
    expect(coachFor([...logs.slice(0, 5), log(42, null, 8)], bar, planned, 'kg', day(56))!.plateau).not.toBeNull();
  });
});

describe('the set count written last (limelog#323)', () => {
  it.each([
    ['8-12 x 3', 8, 12], ['8-12 x3', 8, 12], ['3x8-10', 8, 10], ['AMRAP 3x8', 8, 8], ['3 sets, 8-12', 8, 12],
    ['8-12, 3 sets', 8, 12], ['8 reps x 3', 8, 8], ['8 per side x2', 8, 8], ['10+ x 3', 10, 10], ['8 reps, 3 sets', 8, 8],
    ['4 sets of 12', 12, 12], ['5x5', 5, 5],
  ])('%s → %i to %i', (text, min, max) => {
    expect(parseRepRange(text)).toEqual({ min, max });
  });
});
