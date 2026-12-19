// ── v2 Coach (limelog#256) — what to do next time: double progression ─────
//
// For one exercise, from its logged history and the planned rep range:
//
//   all counting sets at the top of the range    → add weight, back to the bottom
//   some sets below the top, none below the floor → same weight, one more rep
//   a set below the floor                         → repeat the weight
//   below the floor twice at the same weight      → back off 5 %
//   back after 3+ weeks away                      → 90 % of the old weight
//   first session after a deload                  → back to the pre-deload weight
//   bodyweight                                    → one more rep
//
// The answer carries a reason CODE and its numbers, never a sentence: the page
// words it in the user's language and unit. Weights are kg, as stored.

import type { Equipment } from '@/types/program';
import { daysBetween, topSets, topWeightKg, type ExerciseSession } from './history';

export interface RepRange {
  min: number;
  max: number;
}

/** "8-10", "8–12", "5", "10+", "AMRAP 8" → a range. null when no number. */
export function parseRepRange(text: string | undefined | null): RepRange | null {
  if (!text) return null;
  const nums = (text.match(/\d+/g) ?? []).map(Number).filter((n) => n > 0 && n <= 100);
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

/** A weight rounded to a multiple of the increment, for back-offs and deloads
 *  (an "added weight" is last weight plus the increment and is not snapped). */
export function roundToStep(kg: number, step: number): number {
  return Math.max(step, Math.round(kg / step) * step);
}

export type ReasonCode =
  | 'hitTop' // every top set reached the top of the range: add weight
  | 'grind' // reached the top, but it was a grind (RPE 9.5+): repeat
  | 'addRep' // between floor and top: add a rep before weight
  | 'finishSets' // fewer sets than planned: finish them all first
  | 'repeat' // missed the floor: repeat the weight
  | 'backOff' // missed the floor twice at this weight
  | 'afterBreak' // 3+ weeks since the last time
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
  equipment: Equipment | string;
  unit: 'kg' | 'lb';
  /** Local 'YYYY-MM-DD' of today. */
  today: string;
}

const BREAK_DAYS = 21;
const DELOAD_DROP = 0.93;

const sameWeight = (a: number | null, b: number | null) =>
  a == null || b == null ? a === b : Math.abs(a - b) <= Math.max(0.01, a * 0.005);

export function suggestNext(input: SuggestInput): Suggestion | null {
  const { sessions, equipment, unit, today } = input;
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
  const planned = input.plannedSets && input.plannedSets > 0 ? input.plannedSets : tops.length;
  const days = daysBetween(last.date, today);
  const base = { lastWeightKg: W, lastReps: minR, lastSets: tops.length, range };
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

  // Away for three weeks or more: come back lighter.
  if (days >= BREAK_DAYS) {
    return make(roundToStep(W * 0.9, inc), clamp(minR), 'afterBreak', { days, pct: 10, incKg: inc });
  }

  // The session after a deload goes back to the weight before it.
  const before = sessions.length >= 2 ? sessions[sessions.length - 2] : null;
  const beforeW = before ? topWeightKg(before) : null;
  if (beforeW != null && W <= beforeW * DELOAD_DROP && minR >= range.min) {
    return make(beforeW, range.min, 'rebuild', { incKg: inc });
  }

  // Missed the floor.
  if (minR < range.min) {
    const missedBefore =
      before != null &&
      sameWeight(beforeW, W) &&
      Math.min(...topSets(before).map((s) => s.reps)) < range.min;
    if (missedBefore) return make(roundToStep(W * 0.95, inc), range.min, 'backOff', { pct: 5, incKg: inc });
    return make(W, range.min, 'repeat', { incKg: inc });
  }

  // Everything at the top of the range.
  if (minR >= range.max) {
    if (tops.length < planned) return make(W, range.max, 'finishSets', { incKg: inc });
    if (avgRpe != null && avgRpe >= 9.5) return make(W, range.max, 'grind', { rpe: avgRpe, incKg: inc });
    return make(W + inc, range.min, 'hitTop', { incKg: inc });
  }

  // In between: one more rep per set, before any more weight.
  if (tops.length < planned) return make(W, clamp(minR + 1), 'finishSets', { incKg: inc });
  return make(W, Math.min(range.max, minR + 1), 'addRep', { reps: Math.min(range.max, minR + 1), incKg: inc });
}
