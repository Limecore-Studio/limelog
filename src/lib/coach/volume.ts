// ── v2 Coach (limelog#256) — weekly sets per muscle against a target range ─
//
// Counts the sets that did the work (done, reps > 0, warm-ups dropped; see
// history.countingSets) under each exercise's PRIMARY muscle, by the Monday-
// to-Sunday week the workout was finished in. Secondary muscles are not
// credited (the library carries only a primary muscle), so the ranges below
// are set a little lower for the muscles that get a lot of indirect work.
// The ranges are a guide from common hypertrophy recommendations (roughly 10
// to 20 hard sets per muscle per week for growth), not a prescription.

import type { Exercise } from '@/types/program';
import type { SessionLog } from '@/types/logging';
import { sessionMoment } from '@/lib/sessionMoment';
import { localDateKey } from '@/utils/localDate';
import { countingSets, finishedStrength } from './history';

export const MUSCLE_GROUPS = [
  'chest', 'back', 'shoulders', 'biceps', 'triceps', 'quads', 'hamstrings', 'glutes', 'calves', 'core',
] as const;
export type MuscleGroup = (typeof MUSCLE_GROUPS)[number];

/** The library's muscle label for each group (i18n/nameSearch.muscleLabel). */
export const GROUP_LABEL: Record<MuscleGroup, string> = {
  chest: 'Chest', back: 'Back', shoulders: 'Shoulders', biceps: 'Biceps', triceps: 'Triceps',
  quads: 'Quads', hamstrings: 'Hamstrings', glutes: 'Glutes', calves: 'Calves', core: 'Core',
};

type Credit = ReadonlyArray<readonly [MuscleGroup, number]>;

/** primaryMuscle (lower case) → where a set counts. Unlisted muscles (a
 *  custom exercise's free text, 'Full Body', jumps filed under 'Legs') count
 *  nowhere rather than being guessed. */
const CREDIT: Record<string, Credit> = {
  chest: [['chest', 1]],
  'upper chest': [['chest', 1]],
  back: [['back', 1]],
  lats: [['back', 1]],
  traps: [['back', 1]],
  erectors: [['back', 1]],
  shoulders: [['shoulders', 1]],
  'front delt': [['shoulders', 1]],
  'lateral delt': [['shoulders', 1]],
  'rear delt': [['shoulders', 1]],
  biceps: [['biceps', 1]],
  triceps: [['triceps', 1]],
  quads: [['quads', 1]],
  hamstrings: [['hamstrings', 1]],
  glutes: [['glutes', 1]],
  'posterior chain': [['hamstrings', 0.5], ['glutes', 0.5]],
  calves: [['calves', 1]],
  core: [['core', 1]],
  abs: [['core', 1]],
  'hip flexors': [['core', 1]],
};

export function creditFor(primaryMuscle: string): Credit {
  return CREDIT[primaryMuscle.trim().toLowerCase()] ?? [];
}

/** Hard sets per week the heatmap treats as the target. */
export const TARGET_RANGE: Record<MuscleGroup, { min: number; max: number }> = {
  chest: { min: 10, max: 20 },
  back: { min: 10, max: 20 },
  quads: { min: 10, max: 20 },
  shoulders: { min: 8, max: 16 },
  hamstrings: { min: 8, max: 16 },
  glutes: { min: 8, max: 16 },
  biceps: { min: 6, max: 14 },
  triceps: { min: 6, max: 14 },
  calves: { min: 6, max: 14 },
  core: { min: 6, max: 14 },
};

export type VolumeStatus = 'none' | 'low' | 'in' | 'high';

export function volumeStatus(sets: number, range: { min: number; max: number }): VolumeStatus {
  if (sets <= 0) return 'none';
  if (sets < range.min) return 'low';
  return sets > range.max ? 'high' : 'in';
}

/** The Monday of the local week `at` falls in, 'YYYY-MM-DD'. */
export function weekStartKey(at: Date | string): string {
  const d = typeof at === 'string' ? new Date(at) : at;
  const back = (d.getDay() + 6) % 7;
  return localDateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - back));
}

/** The Monday keys of the last `count` weeks ending with the week of `now`. */
export function lastWeeks(now: Date, count: number): string[] {
  const out: string[] = [];
  const back = (now.getDay() + 6) % 7;
  for (let i = count - 1; i >= 0; i--) {
    out.push(localDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - back - 7 * i)));
  }
  return out;
}

/**
 * Sets per muscle group for each of `weeks` (Monday keys, as lastWeeks gives).
 * result[group][i] is the count for weeks[i], to one decimal (a deadlift set
 * counts half to each of two muscles).
 */
export function weeklyVolume(
  logs: readonly SessionLog[],
  exercises: readonly Pick<Exercise, 'id' | 'primaryMuscle'>[],
  weeks: string[],
): Record<MuscleGroup, number[]> {
  const out = Object.fromEntries(MUSCLE_GROUPS.map((g) => [g, weeks.map(() => 0)])) as Record<MuscleGroup, number[]>;
  const index = new Map(weeks.map((w, i) => [w, i]));
  const credit = new Map(exercises.map((e) => [e.id, creditFor(e.primaryMuscle)]));
  for (const log of finishedStrength(logs)) {
    const i = index.get(weekStartKey(sessionMoment(log)));
    if (i === undefined) continue;
    const ids = new Set(log.sets.map((s) => s.exerciseId));
    for (const id of ids) {
      const groups = credit.get(id);
      if (!groups || groups.length === 0) continue;
      const n = countingSets(log, id).length;
      for (const [g, share] of groups) out[g][i] += n * share;
    }
  }
  for (const g of MUSCLE_GROUPS) out[g] = out[g].map((v) => Math.round(v * 10) / 10);
  return out;
}
