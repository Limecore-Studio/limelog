// ── v2 Coach (limelog#256) — what to do next time: double progression ─────
//
// For one exercise, from its logged history and the planned rep range:
//
//   all planned sets done, top sets at the top   → add weight, back to the bottom
//   some sets below the top, none below the floor → same weight, one more rep
//   a set below the floor                         → repeat the weight
//   below the floor twice at the same weight      → back off 5 %
//   back after 3+ weeks away                      → 90 % of the old weight
//   first session after a deload                  → back to the pre-deload weight
//     (not after a back-off, which is built up from, nor after a break)
//   bodyweight                                    → one more rep
//
// The answer carries a reason CODE and its numbers, never a sentence: the page
// words it in the user's language and unit. Weights are kg, as stored.

import type { Equipment } from '@/types/program';
import { repsPart } from '@/lib/repTarget';
import { daysBetween, loadedSessions, topSets, topWeightKg, type ExerciseSession, awayFor } from './history';

export interface RepRange {
  min: number;
  max: number;
}

/** "8-10", "8–12", "5", "10+", "AMRAP 8" → a range. null when no number. */
export function parseRepRange(text: string | undefined | null): RepRange | null {
  if (!text) return null;
  const nums = (repsPart(text).match(/\d+/g) ?? []).map(Number).filter((n) => n > 0 && n <= 100);
  if (nums.length === 0) return null;
  if (nums.length === 1) return { min: nums[0], max: nums[0] };
  const [a, b] = nums;
  return { min: Math.min(a, b), max: Math.max(a, b) };
}

/** Used when a session has no planned rep range. */
export const DEFAULT_RANGE: RepRange = { min: 8, max: 12 };

const LB = 0.45359237;

/** The smallest sensible jump for this equipment, in the user's unit
 *  (an lb user is offered 5 lb, not 2.27 kg shown as 5.0 lb by luck). */
export function incrementKg(equipment: Equipment | string, unit: 'kg' | 'lb', weightKg: number): number {
  if (unit === 'lb') {
    if (equipment === 'kettlebell') return 10 * LB;
    if (weightKg < 20 && equipment !== 'dumbbell') return 2.5 * LB;
    return 5 * LB;
  }
  if (equipment === 'dumbbell') return 2;
  if (equipment === 'kettlebell') return 4;
  return weightKg < 20 ? 1 : 2.5;
}

/** What "add weight" adds. Barbell and machine squats and hinges move twice
 *  the step, as the finish screen always has. */
export function jumpKg(equipment: Equipment | string, unit: 'kg' | 'lb', weightKg: number, pattern?: string): number {
  const step = incrementKg(equipment, unit, weightKg);
  const big =
    (pattern === 'squat' || pattern === 'hinge') && (equipment === 'barbell' || equipment === 'machine') && weightKg >= 20;
  return big ? step * 2 : step;
}

/** `pct` percent lighter, on the step grid, and always at least one step
 *  lighter (limelog#286). The same weight only when there is nothing below.
 *  An "added weight" is last weight plus the jump and is not snapped. */
export function lighterKg(weightKg: number, pct: number, step: number): number {
  const snapped = Math.floor((weightKg * (1 - pct / 100)) / step + 1e-6) * step;
  const lighter = Math.min(snapped, weightKg - step);
  return lighter > 1e-6 ? lighter : weightKg;
}

export type ReasonCode =
  | 'hitTop' // every top set reached the top of the range: add weight
  | 'grind' // reached the top, but it was a grind (RPE 9.5+): repeat
  | 'addRep' // between floor and top: add a rep before weight
  | 'finishSets' // fewer sets than planned: finish them all first
  | 'repeat' // missed the floor: repeat the weight
  | 'backOff' // missed the floor twice at this weight
  | 'afterBreak' // 3+ weeks since the last time
  | 'afterBreakUnlogged' // trained since a break, but at no weight to go by
  | 'rebuild' // the session after a deload: back to the earlier weight
  | 'repsOnly'; // bodyweight: one more rep

export interface Suggestion {
  /** Kilograms; null for a bodyweight exercise. */
  weightKg: number | null;
  /** Target reps for each set. */
  reps: number;
  sets: number;
  reason: {
    code: ReasonCode;
    /** What the sentence is about, all numbers (kg, reps, sets, days, %, RPE). */
    data: { lastWeightKg: number | null; lastReps: number; lastSets: number; reps?: number; incKg?: number; days?: number; pct?: number; rpe?: number; range: RepRange };
  };
}

export interface SuggestInput {
  /** The exercise's sessions, oldest first (history.exerciseSessions). */
  sessions: ExerciseSession[];
  range: RepRange | null;
  /** Planned sets, when the exercise is in a session template. */
  plannedSets: number | null;
  /** Planned RPE: a set above it is not yet room to add weight. */
  targetRpe?: number;
  /** Movement pattern, for the size of the jump. */
  pattern?: string;
  equipment: Equipment | string;
  unit: 'kg' | 'lb';
  /** Local 'YYYY-MM-DD' of today. */
  today: string;
}

export const BREAK_DAYS = 21;
const DELOAD_DROP = 0.97;

const sameWeight = (a: number | null, b: number | null) =>
  a == null || b == null ? a === b : Math.abs(a - b) <= Math.max(0.01, a * 0.005);

export function suggestNext(input: SuggestInput): Suggestion | null {
  const { equipment, unit, today } = input;
  const sessions = loadedSessions(input.sessions, equipment);
  if (sessions.length === 0) return null;
  const range = input.range ?? DEFAULT_RANGE;
  const last = sessions[sessions.length - 1];
  const tops = topSets(last);
  if (tops.length === 0) return null;

  const W = topWeightKg(last);
  const reps = tops.map((s) => s.reps);
  const minR = Math.min(...reps);
  const rpes = tops.map((s) => s.rpe).filter((x): x is number => x != null);
  const avgRpe = rpes.length ? rpes.reduce((a, b) => a + b, 0) / rpes.length : null;
  const done = last.doneSets ?? last.sets.length;
  const planned = input.plannedSets && input.plannedSets > 0 ? input.plannedSets : done;
  // Since the lift was last trained, with a weight written down or without.
  const days = daysBetween(input.sessions[input.sessions.length - 1].date, today);
  const base = { lastWeightKg: W, lastReps: minR, lastSets: done, range };
  const make = (weightKg: number | null, r: number, code: ReasonCode, extra: Partial<Suggestion['reason']['data']> = {}): Suggestion => ({
    weightKg,
    reps: r,
    sets: planned,
    reason: { code, data: { ...base, ...extra } },
  });
  const clamp = (r: number) => Math.min(range.max, Math.max(range.min, r));

  // Bodyweight: no load to add, so reps.
  if (W == null) return make(null, minR + 1, 'repsOnly', { reps: minR + 1 });

  const inc = incrementKg(equipment, unit, W);

  // Away for three weeks or more since that weight was lifted: come back
  // lighter, also when the lift has been done without one since (limelog#337).
  if (awayFor(input.sessions, last.date, today, BREAK_DAYS)) {
    const code = days >= BREAK_DAYS ? 'afterBreak' : 'afterBreakUnlogged';
    return make(lighterKg(W, 10, inc), clamp(minR), code, { days, pct: 10, incKg: inc });
  }

  // The session after a deload goes back to the weight before it. Not when the
  // lighter session followed a miss (a back-off is built up from in normal
  // steps, or it loops) or a break (limelog#275).
  const before = sessions.length >= 2 ? sessions[sessions.length - 2] : null;
  const beforeW = before ? topWeightKg(before) : null;
  if (
    before != null && beforeW != null && W <= beforeW * DELOAD_DROP && minR >= range.min &&
    !awayFor(input.sessions, before.date, last.date, BREAK_DAYS) &&
    Math.min(...topSets(before).map((s) => s.reps)) >= range.min
  ) {
    return make(beforeW, range.min, 'rebuild', { incKg: inc });
  }

  // Missed the floor.
  if (minR < range.min) {
    const missedBefore =
      before != null &&
      sameWeight(beforeW, W) &&
      Math.min(...topSets(before).map((s) => s.reps)) < range.min;
    if (missedBefore) return make(lighterKg(W, 5, inc), range.min, 'backOff', { pct: 5, incKg: inc });
    return make(W, range.min, 'repeat', { incKg: inc });
  }

  // A set made lighter after the top weight that still fell short of the reps
  // was not done. One that reached them is a back-off; lighter sets before the
  // top weight are the ramp up to it.
  const fromTop = last.sets.slice(last.sets.indexOf(tops[0]) + 1);
  const short = fromTop.filter((s) => !tops.includes(s) && s.reps < range.min).length
    + (last.lightAfterTop ?? []).filter((r) => r < range.min).length;
  const held = done - short;

  // Everything at the top of the range.
  if (minR >= range.max) {
    if (held < planned) return make(W, range.max, 'finishSets', { incKg: inc, lastSets: held });
    // limelog#318: at the planned RPE is as planned, so it counts.
    const hard = input.targetRpe !== undefined
      ? rpes.some((r) => r > input.targetRpe!)
      : avgRpe != null && avgRpe >= 9.5;
    // With a planned RPE, the figure quoted is the set that went over it.
    const rpe = input.targetRpe !== undefined ? Math.max(...rpes) : avgRpe!;
    if (hard) return make(W, range.max, 'grind', { rpe, incKg: inc });
    const jump = jumpKg(equipment, unit, W, input.pattern);
    return make(W + jump, range.min, 'hitTop', { incKg: jump });
  }

  // In between: one more rep per set, before any more weight.
  if (held < planned) return make(W, clamp(minR + 1), 'finishSets', { incKg: inc, lastSets: held });
  return make(W, Math.min(range.max, minR + 1), 'addRep', { reps: Math.min(range.max, minR + 1), incKg: inc });
}
