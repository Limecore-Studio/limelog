// Follows Coach's own suggestions for many sessions (limelog#272–#275, #285,
// #286). The rules interact, so they are tested together and over time, not
// one branch at a time.
import { describe, expect, it } from 'vitest';
import type { SessionLog, SetLog } from '@/types/logging';
import { coachFor, type CoachResult } from './forExercise';
import { parseRepRange } from './progression';

interface Done { weight: number | null; reps: number }

const LB = 0.45359237;
const day = (i: number) => new Date(Date.UTC(2025, 0, 6 + i, 12)).toISOString().slice(0, 10);

let id = 0;
function sessionLog(date: string, sets: Done[]): SessionLog {
  const n = ++id;
  return {
    id: `log-${n}`, loggedAt: `${date}T10:00:00`, finalizedAt: `${date}T11:00:00`, perceivedFatigue: null,
    sets: sets.map((s, i): SetLog => ({
      id: `set-${n}-${i}`, sessionLogId: `log-${n}`, exerciseId: 'ex', setNumber: i + 1,
      weightKg: s.weight, reps: s.reps, rpe: null, completed: true,
    })),
  };
}

interface Setup {
  range: string;
  start: number | null;
  equipment: string;
  pattern?: string;
  unit?: 'kg' | 'lb';
  every?: number;
  sets?: number;
}

/** What the screen shows as the next target: the deload if the lift is stalled. */
function target(coach: CoachResult): Done & { sets: number; deload: boolean; code: string } {
  if (coach.plateau) {
    const d = coach.plateau.deload;
    return { weight: d.weightKg, reps: d.reps, sets: d.sets, deload: true, code: 'deload' };
  }
  const s = coach.suggestion!;
  return { weight: s.weightKg, reps: s.reps, sets: s.sets, deload: false, code: s.reason.code };
}

/**
 * `perform` turns the suggestion into what the lifter actually does. Returns
 * every suggestion with the session it was made from.
 */
function run(setup: Setup, sessions: number, perform: (t: Done & { sets: number }, i: number) => Done[]) {
  const sets = setup.sets ?? 3;
  const range = parseRepRange(setup.range)!;
  const planned = { targetReps: setup.range, targetSets: sets };
  const ex = { id: 'ex', equipment: setup.equipment, movementPattern: setup.pattern ?? 'push' };
  const every = setup.every ?? 4;
  let done: Done[] = Array.from({ length: sets }, () => ({ weight: setup.start, reps: range.min }));
  const logs: SessionLog[] = [];
  const history: Array<{ done: Done[]; next: ReturnType<typeof target> }> = [];
  for (let i = 0; i < sessions; i++) {
    logs.push(sessionLog(day(i * every), done));
    const next = target(coachFor(logs, ex, planned, setup.unit ?? 'kg', day((i + 1) * every))!);
    history.push({ done, next });
    done = perform(next, i);
  }
  return history;
}

const exactly = (t: Done & { sets: number }): Done[] => Array.from({ length: t.sets }, () => ({ weight: t.weight, reps: t.reps }));
const top = (sets: Done[]) => Math.max(0, ...sets.map((s) => s.weight ?? 0));

const SETUPS: Setup[] = [];
for (const range of ['5', '3-5', '5-8', '6-10', '8-12', '12-20', '20-30']) {
  for (const [equipment, start, pattern] of [
    ['barbell', 20, 'push'], ['barbell', 40, 'push'], ['barbell', 80, 'push'], ['barbell', 140, 'squat'],
    ['dumbbell', 8, 'push'], ['dumbbell', 30, 'push'], ['kettlebell', 16, 'hinge'], ['machine', 100, 'squat'],
    ['bodyweight', null, 'pull'],
  ] as const) {
    for (const every of [3, 7]) SETUPS.push({ range, equipment, start, pattern, every });
  }
  SETUPS.push({ range, equipment: 'barbell', start: 225 * LB, unit: 'lb' });
  SETUPS.push({ range, equipment: 'dumbbell', start: 50 * LB, unit: 'lb' });
}

const name = (s: Setup) => `${s.equipment} ${s.start === null ? '' : Math.round(s.start)} ${s.unit ?? 'kg'} ${s.range} every ${s.every ?? 4}d`;

describe('a lifter who does exactly what Coach says', () => {
  it.each(SETUPS.map((s) => [name(s), s] as const))('%s: is never deloaded or set back', (_, setup) => {
    const h = run(setup, 40, exactly);
    for (const [i, step] of h.entries()) {
      expect(step.next.deload, `session ${i + 1}`).toBe(false);
      expect(['hitTop', 'addRep', 'repsOnly'], `session ${i + 1}`).toContain(step.next.code);
      expect(step.next.weight ?? 0, `session ${i + 1}`).toBeGreaterThanOrEqual(top(step.done));
    }
    // And it is progress, not standing still.
    const first = h[0].done[0];
    const last = h[h.length - 1].done[0];
    expect((last.weight ?? 0) > (first.weight ?? 0) || last.reps > first.reps).toBe(true);
  });
});

/** A lifter with a ceiling: reps fall short above what they can do. */
const capped = (capKg: number, repsAtCap: number) => (t: Done & { sets: number }): Done[] =>
  Array.from({ length: t.sets }, () => {
    const w = t.weight ?? 0;
    const can = w >= capKg - 0.01 ? (w > capKg + 0.01 ? repsAtCap - 3 : repsAtCap) : t.reps;
    return { weight: t.weight, reps: Math.max(1, Math.min(t.reps, can)) };
  });

describe('a lifter who is stuck', () => {
  const stuck: Array<[string, Setup, ReturnType<typeof capped>]> = [];
  for (const [range, repsAtCap] of [['5', 3], ['5', 5], ['5-8', 4], ['5-8', 6], ['8-12', 8], ['8-12', 10], ['12-20', 14]] as const) {
    for (const [equipment, start] of [['barbell', 20], ['barbell', 100], ['dumbbell', 30], ['kettlebell', 16]] as const) {
      const setup = { range, equipment, start };
      stuck.push([`${name(setup)} stuck at ${repsAtCap}`, setup, capped(start, repsAtCap)]);
    }
  }

  it('is deloaded at all, so the checks below are not vacuous', () => {
    const between = stuck.filter(([, setup, perform]) => run(setup, 60, perform).some((s) => s.next.deload));
    expect(between.length).toBeGreaterThan(stuck.length / 4);
  });

  it.each(stuck)('%s: gets several normal sessions between lighter ones', (_, setup, perform) => {
    const h = run(setup, 60, perform);
    const deloads = h.map((s, i) => (s.next.deload ? i : -1)).filter((i) => i >= 0);
    for (let i = 1; i < deloads.length; i++) expect(deloads[i] - deloads[i - 1]).toBeGreaterThanOrEqual(5);
    // Never lighter, straight back, lighter again.
    for (let i = 2; i < h.length; i++) {
      const lighter = (k: number) => h[k].next.code === 'deload' || h[k].next.code === 'backOff';
      expect(lighter(i) && h[i - 1].next.code === 'rebuild' && lighter(i - 2), `session ${i + 1}`).toBe(false);
    }
    // A lighter suggestion is really lighter.
    for (const [i, step] of h.entries()) {
      if (step.next.code === 'deload' || step.next.code === 'backOff') {
        expect(step.next.weight!, `session ${i + 1}: ${step.next.code}`).toBeLessThan(top(step.done));
      }
    }
  });
});

describe('sessions that are not a straight set of work', () => {
  const planned = { targetReps: '5-8', targetSets: 4 };
  const bar = { id: 'ex', equipment: 'barbell', movementPattern: 'push' };

  it('adds weight after a top set and back-offs (#274)', () => {
    const logs = [sessionLog(day(0), [{ weight: 100, reps: 8 }, { weight: 80, reps: 8 }, { weight: 80, reps: 8 }, { weight: 80, reps: 8 }])];
    const s = coachFor(logs, bar, planned, 'kg', day(4))!.suggestion!;
    expect([s.reason.code, s.weightKg]).toEqual(['hitTop', 102.5]);
  });

  it('adds weight after a ramp up to a top set (#274)', () => {
    const logs = [sessionLog(day(0), [{ weight: 60, reps: 5 }, { weight: 80, reps: 5 }, { weight: 100, reps: 5 }])];
    const s = coachFor(logs, bar, { targetReps: '3-5', targetSets: 3 }, 'kg', day(4))!.suggestion!;
    expect([s.reason.code, s.weightKg]).toEqual(['hitTop', 102.5]);
  });

  it('counts warm-ups below 60 % as sets done', () => {
    const logs = [sessionLog(day(0), [{ weight: 40, reps: 5 }, { weight: 70, reps: 5 }, { weight: 120, reps: 5 }])];
    expect(coachFor(logs, bar, { targetReps: '3-5', targetSets: 3 }, 'kg', day(4))!.suggestion!.reason.code).toBe('hitTop');
  });

  it('builds back up in normal steps after a break (#275)', () => {
    const four = (weight: number) => Array.from({ length: 4 }, () => ({ weight, reps: 8 }));
    const before = sessionLog(day(0), four(100));
    const back = coachFor([before], bar, planned, 'kg', day(50))!.suggestion!;
    expect([back.reason.code, back.weightKg]).toEqual(['afterBreak', 90]);
    const next = coachFor([before, sessionLog(day(50), four(90))], bar, planned, 'kg', day(54))!.suggestion!;
    expect([next.reason.code, next.weightKg]).toEqual(['hitTop', 92.5]);
  });

  it('does not call a lift stalled while the lifter is away', () => {
    const logs = [0, 7, 14, 21, 28].map((d) => sessionLog(day(d), [{ weight: 100, reps: 5 }]));
    expect(coachFor(logs, bar, planned, 'kg', day(35))!.plateau).not.toBeNull();
    expect(coachFor(logs, bar, planned, 'kg', day(70))!.plateau).toBeNull();
  });

  it('keeps the load after one session logged without a weight (#285)', () => {
    const three = (weight: number | null) => Array.from({ length: 3 }, () => ({ weight, reps: 8 }));
    const logs = [sessionLog(day(0), three(100)), sessionLog(day(4), three(null))];
    const s = coachFor(logs, bar, { targetReps: '8', targetSets: 3 }, 'kg', day(8))!.suggestion!;
    expect([s.reason.code, s.weightKg]).toEqual(['hitTop', 102.5]);
    const pullUp = { id: 'ex', equipment: 'bodyweight', movementPattern: 'pull' };
    expect(coachFor(logs, pullUp, planned, 'kg', day(8))!.suggestion!.weightKg).toBeNull();
  });

  it('suggests something lighter on the lightest lifts (#286)', () => {
    const miss = (weight: number) => Array.from({ length: 4 }, () => ({ weight, reps: 3 }));
    const logs = [sessionLog(day(0), miss(20)), sessionLog(day(4), miss(20))];
    expect(coachFor(logs, bar, planned, 'kg', day(8))!.suggestion!.weightKg).toBe(17.5);
  });

  it('waits for the planned RPE before adding weight, as the finish screen does', () => {
    const log = sessionLog(day(0), [{ weight: 100, reps: 8 }]);
    log.sets[0].rpe = 8.5;
    const s = coachFor([log], bar, { targetReps: '5-8', targetSets: 1, targetRpe: 8 }, 'kg', day(4))!.suggestion!;
    expect(s.reason.code).toBe('grind');
  });
});
