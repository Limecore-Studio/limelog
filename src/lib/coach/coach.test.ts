import { describe, it, expect } from 'vitest';
import type { SessionLog, SetLog } from '@/types/logging';
import { countingSets, exerciseSessions, topSets, type ExerciseSession } from './history';
import { parseRepRange, suggestNext, incrementKg, type SuggestInput } from './progression';
import { detectPlateau, sessionScore } from './plateau';
import { creditFor, lastWeeks, volumeStatus, weekStartKey, weeklyVolume } from './volume';

// ── builders ──────────────────────────────────────────────────────────────
let n = 0;
const set = (exerciseId: string, weightKg: number | null, reps: number, rpe: number | null = null, completed = true): SetLog => ({
  id: `s${++n}`, sessionLogId: 'l', exerciseId, setNumber: n, weightKg, reps, rpe, completed,
});
const log = (date: string, sets: SetLog[], extra: Partial<SessionLog> = {}): SessionLog => ({
  id: `log-${date}-${++n}`, loggedAt: `${date}T10:00:00`, finalizedAt: `${date}T11:00:00`, perceivedFatigue: null, sets, ...extra,
});
const sess = (date: string, sets: Array<[number | null, number, (number | null)?]>): ExerciseSession => ({
  logId: date, date, moment: new Date(`${date}T10:00:00`).getTime(),
  sets: sets.map(([w, r, rpe]) => ({ weightKg: w, reps: r, rpe: rpe ?? null })),
});
/** The date i weeks after 2026-11-01. */
const wk = (i: number) => new Date(Date.UTC(2026, 10, 1 + i * 7)).toISOString().slice(0, 10);
const input = (sessions: ExerciseSession[], over: Partial<SuggestInput> = {}): SuggestInput => ({
  sessions, range: { min: 8, max: 10 }, plannedSets: 3, equipment: 'barbell', unit: 'kg', today: '2026-12-18', ...over,
});

// ── history ───────────────────────────────────────────────────────────────
describe('history', () => {
  it('counts done sets with reps, drops warm-ups, ignores other exercises, unfinished and cardio logs', () => {
    const logs = [
      log('2026-12-10', [set('sq', 40, 10), set('sq', 100, 5), set('sq', 100, 5), set('sq', 100, 4, null, false), set('bp', 60, 8)]),
      log('2026-12-12', [set('sq', 100, 5)], { finalizedAt: undefined }),
      log('2026-12-13', [set('sq', 100, 5)], { activityType: 'run' }),
    ];
    const s = exerciseSessions(logs, 'sq');
    expect(s).toHaveLength(1);
    expect(s[0].sets.map((x) => [x.weightKg, x.reps])).toEqual([[100, 5], [100, 5]]); // 40 kg is a warm-up
  });
  it('a bodyweight set stays bodyweight (null), and top sets exclude back-offs', () => {
    expect(countingSets(log('2026-12-10', [set('pu', 0, 8), set('pu', 0, 7)]), 'pu').map((x) => x.weightKg)).toEqual([null, null]);
    expect(topSets(sess('2026-12-10', [[100, 5], [100, 5], [80, 10]])).map((x) => x.reps)).toEqual([5, 5]);
  });
});

// ── rep range ─────────────────────────────────────────────────────────────
describe('parseRepRange', () => {
  it.each([
    ['8-10', { min: 8, max: 10 }], ['8–12', { min: 8, max: 12 }], ['5', { min: 5, max: 5 }],
    ['10+', { min: 10, max: 10 }], ['12 - 8', { min: 8, max: 12 }],
  ])('%s', (text, want) => expect(parseRepRange(text)).toEqual(want));
  it('no number is null', () => {
    expect(parseRepRange('AMRAP')).toBeNull();
    expect(parseRepRange('')).toBeNull();
    expect(parseRepRange(undefined)).toBeNull();
  });
});

// ── double progression ────────────────────────────────────────────────────
describe('suggestNext', () => {
  it('no history: nothing to suggest', () => expect(suggestNext(input([]))).toBeNull());

  it('all sets at the top of the range: add weight, back to the bottom', () => {
    const r = suggestNext(input([sess('2026-12-15', [[80, 10], [80, 10], [80, 10]])]))!;
    expect(r).toMatchObject({ weightKg: 82.5, reps: 8, sets: 3 });
    expect(r.reason.code).toBe('hitTop');
  });

  it('some sets below the top: same weight, one more rep than the weakest set', () => {
    const r = suggestNext(input([sess('2026-12-15', [[80, 10], [80, 9], [80, 8]])]))!;
    expect(r).toMatchObject({ weightKg: 80, reps: 9 });
    expect(r.reason.code).toBe('addRep');
  });

  it('never suggests more than the top of the range', () => {
    const r = suggestNext(input([sess('2026-12-15', [[80, 10], [80, 10], [80, 9]])]))!;
    expect(r.reps).toBe(10);
  });

  it('a set under the floor: repeat the weight, aim for the floor', () => {
    const r = suggestNext(input([sess('2026-12-15', [[80, 8], [80, 7], [80, 6]])]))!;
    expect(r).toMatchObject({ weightKg: 80, reps: 8 });
    expect(r.reason.code).toBe('repeat');
  });

  it('under the floor twice at the same weight: back off 5 %, on the plate grid', () => {
    const r = suggestNext(input([sess('2026-12-11', [[80, 7], [80, 6], [80, 6]]), sess('2026-12-15', [[80, 7], [80, 7], [80, 6]])]))!;
    expect(r.reason.code).toBe('backOff');
    expect(r.weightKg).toBe(75); // 76 → nearest 2.5
  });

  it('a miss at a different weight than before is just a repeat', () => {
    const r = suggestNext(input([sess('2026-12-11', [[75, 7], [75, 6], [75, 6]]), sess('2026-12-15', [[80, 7], [80, 7], [80, 6]])]))!;
    expect(r.reason.code).toBe('repeat');
  });

  it('top reps but a grind (RPE 9.5+): repeat, do not add', () => {
    const r = suggestNext(input([sess('2026-12-15', [[80, 10, 9.5], [80, 10, 10], [80, 10, 10]])]))!;
    expect(r).toMatchObject({ weightKg: 80, reps: 10 });
    expect(r.reason.code).toBe('grind');
  });

  it('fewer sets than planned: finish them first, even at the top of the range', () => {
    const r = suggestNext(input([sess('2026-12-15', [[80, 10], [80, 10]])]))!;
    expect(r.reason.code).toBe('finishSets');
    expect(r.weightKg).toBe(80);
  });

  it('a single rep target (5×5) adds weight once every set is hit', () => {
    const r = suggestNext(input([sess('2026-12-15', [[100, 5], [100, 5], [100, 5]])], { range: { min: 5, max: 5 } }))!;
    expect(r).toMatchObject({ weightKg: 102.5, reps: 5 });
  });

  it('back after three weeks: 90 %, on the grid', () => {
    const r = suggestNext(input([sess('2026-11-20', [[100, 10], [100, 10], [100, 10]])]))!;
    expect(r.reason.code).toBe('afterBreak');
    expect(r.weightKg).toBe(90);
    expect(r.reason.data.days).toBe(28);
  });

  it('the session after a deload goes back to the weight before it', () => {
    const r = suggestNext(input([sess('2026-12-08', [[100, 8], [100, 8], [100, 8]]), sess('2026-12-15', [[90, 8], [90, 8], [90, 8]])]))!;
    expect(r.reason.code).toBe('rebuild');
    expect(r.weightKg).toBe(100);
  });

  it('bodyweight: one more rep', () => {
    const r = suggestNext(input([sess('2026-12-15', [[null, 8], [null, 7], [null, 7]])]))!;
    expect(r).toMatchObject({ weightKg: null, reps: 8 });
    expect(r.reason.code).toBe('repsOnly');
  });

  it('no planned range falls back to 8–12', () => {
    const r = suggestNext(input([sess('2026-12-15', [[50, 12], [50, 12]])], { range: null, plannedSets: null }))!;
    expect(r.reason.data.range).toEqual({ min: 8, max: 12 });
    expect(r.weightKg).toBe(52.5);
  });

  it('an lb user is offered 5 lb, a light dumbbell lift its own step', () => {
    expect(incrementKg('barbell', 'lb', 100)).toBeCloseTo(2.2680, 3);
    expect(incrementKg('dumbbell', 'kg', 10)).toBe(2);
    expect(incrementKg('cable', 'kg', 12)).toBe(1);
  });

  it('never writes anything: the input sessions are untouched', () => {
    const s = [sess('2026-12-15', [[80, 10], [80, 10], [80, 10]])];
    const copy = JSON.stringify(s);
    suggestNext(input(s));
    expect(JSON.stringify(s)).toBe(copy);
  });
});

// ── plateau and deload ────────────────────────────────────────────────────
describe('detectPlateau', () => {
  const flat = (dates: string[], w = 100, reps = 5) => dates.map((d) => sess(d, [[w, reps], [w, reps], [w, reps]]));

  it('under five sessions: too early to say', () => {
    expect(detectPlateau(flat(['2026-11-01', '2026-11-08', '2026-11-15', '2026-11-22']), { equipment: 'barbell', unit: 'kg' })).toBeNull();
  });

  it('progressing lifts are not plateaus', () => {
    const s = ['2026-11-01', '2026-11-08', '2026-11-15', '2026-11-22', '2026-11-29', '2026-12-06'].map((d, i) => sess(d, [[100 + i * 2.5, 5]]));
    expect(detectPlateau(s, { equipment: 'barbell', unit: 'kg' })).toBeNull();
  });

  it('no new best for four sessions over two weeks: a plateau with a 10 % deload', () => {
    const s = [
      sess('2026-11-01', [[95, 5]]), sess('2026-11-08', [[100, 5]]), // the best
      ...flat(['2026-11-15', '2026-11-22', '2026-11-29', '2026-12-06'], 100, 5),
    ];
    const p = detectPlateau(s, { equipment: 'barbell', unit: 'kg', plannedSets: 3 })!;
    expect(p.sessions).toBe(4);
    expect(p.deload).toEqual({ weightKg: 90, reps: 5, sets: 2, pct: 10 });
  });

  it('four sessions inside one week is not two weeks of stall', () => {
    const s = [sess('2026-11-01', [[95, 5]]), sess('2026-11-08', [[100, 5]]), ...flat(['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12'])];
    expect(detectPlateau(s, { equipment: 'barbell', unit: 'kg' })).toBeNull();
  });

  it('a wobble inside 1 % of the best is not progress', () => {
    const weights = [95, 100, 100, 99.6, 100, 100.4];
    const s = weights.map((w, i) => sess(wk(i), [[w, 5]]));
    expect(detectPlateau(s, { equipment: 'barbell', unit: 'kg' })?.sessions).toBe(4);
  });

  it('the deloaded session itself is not flagged again', () => {
    const s = [
      sess('2026-11-01', [[95, 5]]), sess('2026-11-08', [[100, 5]]),
      ...flat(['2026-11-15', '2026-11-22', '2026-11-29'], 100, 5),
      sess('2026-12-06', [[90, 5], [90, 5]]),
    ];
    expect(detectPlateau(s, { equipment: 'barbell', unit: 'kg' })).toBeNull();
  });

  it('bodyweight lifts are judged on reps', () => {
    const s = [6, 8, 8, 8, 8, 8].map((r, i) => sess(wk(i), [[null, r]]));
    expect(detectPlateau(s, { equipment: 'bodyweight', unit: 'kg' })?.deload.weightKg).toBeNull();
    expect(sessionScore(s[0])).toBe(6);
  });
});

// ── volume ────────────────────────────────────────────────────────────────
describe('weekly volume', () => {
  const ex = [
    { id: 'bp', primaryMuscle: 'Chest' }, { id: 'dl', primaryMuscle: 'Posterior Chain' },
    { id: 'jump', primaryMuscle: 'Legs' }, { id: 'custom', primaryMuscle: 'Sandbag' },
  ];
  it('maps muscles, unknown ones to nowhere', () => {
    expect(creditFor('Upper Chest')).toEqual([['chest', 1]]);
    expect(creditFor(' lats ')).toEqual([['back', 1]]);
    expect(creditFor('Legs')).toEqual([]);
    expect(creditFor('Sandbag')).toEqual([]);
  });

  it('weeks run Monday to Sunday', () => {
    expect(weekStartKey(new Date(2026, 11, 20))).toBe('2026-12-14'); // a Sunday
    expect(weekStartKey(new Date(2026, 11, 21))).toBe('2026-12-21'); // the next Monday
    expect(lastWeeks(new Date(2026, 11, 18), 3)).toEqual(['2026-11-30', '2026-12-07', '2026-12-14']);
  });

  it('counts working sets per week, a deadlift set half to each of two muscles', () => {
    const logs = [
      log('2026-12-15', [set('bp', 40, 10), set('bp', 80, 8), set('bp', 80, 8), set('bp', 80, 7, null, false), set('dl', 140, 5), set('dl', 140, 5), set('jump', null, 5), set('custom', 20, 10)]),
      log('2026-12-08', [set('bp', 80, 8)]),
      log('2026-12-17', [set('bp', 80, 8)], { activityType: 'run' }),
    ];
    const weeks = lastWeeks(new Date(2026, 11, 18), 2); // 12-07, 12-14
    const v = weeklyVolume(logs, ex, weeks);
    expect(v.chest).toEqual([1, 2]); // warm-up and the unticked set not counted
    expect(v.hamstrings).toEqual([0, 1]);
    expect(v.glutes).toEqual([0, 1]);
    expect(v.quads).toEqual([0, 0]);
  });

  it('status against the range', () => {
    const r = { min: 10, max: 20 };
    expect([0, 4, 10, 20, 21].map((x) => volumeStatus(x, r))).toEqual(['none', 'low', 'in', 'in', 'high']);
  });
});
