// ── v2 Coach (limelog#256) — shared reading of the logged history ─────────
//
// Rule-based and offline: no AI service, nothing sent anywhere. Everything in
// lib/coach only READS the session logs. A suggestion is a suggestion: it is
// never written into a set, and the logged sets stay the record.

import type { SessionLog } from '@/types/logging';
import type { Program } from '@/types/program';
import { sessionMoment } from '@/lib/sessionMoment';
import { localDateKey } from '@/utils/localDate';

export interface WorkingSet {
  /** Kilograms; null for a bodyweight set. */
  weightKg: number | null;
  reps: number;
  rpe: number | null;
}

export interface ExerciseSession {
  logId: string;
  /** Local day, 'YYYY-MM-DD'. */
  date: string;
  /** ms, for ordering. */
  moment: number;
  /** Counting sets only: done, with reps, warm-ups dropped. */
  sets: WorkingSet[];
  /** Every done set with reps, warm-ups and unweighted ones included: what
   *  "all planned sets done" is measured against (limelog#274). Defaults to
   *  `sets.length`. */
  doneSets?: number;
  /** Reps of the sets done after the top weight but too light to count here:
   *  a failed set dropped far is still a set that was not made (#325). */
  lightAfterTop?: number[];
  /** Logged in a deload phase: trained, but says nothing about the next
   *  weight (limelog#338). */
  deload?: boolean;
}

/** The session templates in a deload phase. A log whose template is gone is
 *  not known to be one. */
export function deloadTemplates(programs: readonly Pick<Program, 'phases' | 'sessions'>[]): Set<string> {
  return new Set(programs.flatMap((p) => {
    const phases = new Set(p.phases.filter((ph) => ph.type === 'deload').map((ph) => ph.id));
    return p.sessions.filter((s) => phases.has(s.phaseId)).map((s) => s.id);
  }));
}

/** A set lighter than this share of the exercise's heaviest set that day is
 *  a warm-up, and counts for nothing here (not volume, not the top set). */
export const WARMUP_SHARE = 0.6;

/** Done sets of one exercise in one log, warm-ups dropped. The completed flag
 *  and reps > 0 are the same bar the LAST line uses (limelog#42). */
export function countingSets(log: Pick<SessionLog, 'sets'>, exerciseId: string): WorkingSet[] {
  const done = log.sets.filter(
    (s) => s.exerciseId === exerciseId && s.completed && s.reps != null && s.reps > 0,
  );
  const heaviest = Math.max(0, ...done.map((s) => s.weightKg ?? 0));
  return done
    .filter((s) => heaviest <= 0 || (s.weightKg ?? 0) >= heaviest * WARMUP_SHARE)
    .sort((a, b) => a.setNumber - b.setNumber)
    .map((s) => ({
      weightKg: s.weightKg != null && s.weightKg > 0 ? s.weightKg : null,
      reps: s.reps!,
      rpe: s.rpe ?? null,
    }));
}

/** How long a workout on another device may go without a change and still be
 *  going. */
const STILL_GOING_MS = 60 * 60_000;

/** limelog#288: a pulled workout always has a `finalizedAt`, also when the
 *  other device is still adding sets to it. Its row changes with every set, so
 *  one of today or yesterday (a workout past midnight) that changed within the
 *  last hour is left out until it has been quiet for that long. */
function maybeStillGoing(l: SessionLog, now: number): boolean {
  if (l.origin !== 'cloud' || !l.cloudChangedAt) return false;
  if (now - Date.parse(l.cloudChangedAt) >= STILL_GOING_MS) return false;
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  return localDateKey(new Date(l.loggedAt)) >= localDateKey(yesterday);
}

/** Finished strength workouts only (no cardio, no unfinished one). */
export function finishedStrength(logs: readonly SessionLog[], now = Date.now()): SessionLog[] {
  return logs.filter((l) => l.finalizedAt !== undefined && !l.activityType && !maybeStillGoing(l, now));
}

/** The sessions that counted for an exercise, oldest first. */
export function exerciseSessions(
  logs: readonly SessionLog[],
  exerciseId: string,
  deloads?: ReadonlySet<string>,
): ExerciseSession[] {
  const out: ExerciseSession[] = [];
  for (const l of finishedStrength(logs)) {
    const sets = countingSets(l, exerciseId);
    if (sets.length === 0) continue;
    const at = sessionMoment(l);
    const all = l.sets
      .filter((s) => s.exerciseId === exerciseId && s.completed && s.reps != null && s.reps > 0)
      .sort((a, b) => a.setNumber - b.setNumber);
    const heaviest = Math.max(0, ...all.map((s) => s.weightKg ?? 0));
    const top = all.findIndex((s) => (s.weightKg ?? 0) >= heaviest * 0.97);
    const lightAfterTop = all.slice(top + 1)
      .filter((s) => (s.weightKg ?? 0) < heaviest * WARMUP_SHARE)
      .map((s) => s.reps!);
    out.push({
      logId: l.id, date: localDateKey(at), moment: new Date(at).getTime(), sets, doneSets: all.length, lightAfterTop,
      deload: deloads?.has(l.sessionTemplateId ?? '') ?? false,
    });
  }
  return out.sort((a, b) => a.moment - b.moment);
}

/** The heaviest weight of a session, or null for a bodyweight session. */
export function topWeightKg(s: ExerciseSession): number | null {
  const w = Math.max(0, ...s.sets.map((x) => x.weightKg ?? 0));
  return w > 0 ? w : null;
}

/**
 * The sessions a lift can be judged on. limelog#285: for a lift done with a
 * load, a session logged without any weight says nothing about the load (it
 * was not typed in), so it is left out rather than read as bodyweight. A
 * bodyweight exercise, or one that never had a weight, keeps them all.
 */
export function loadedSessions(sessions: ExerciseSession[], equipment: string): ExerciseSession[] {
  const weighted = equipment === 'bodyweight' ? [] : sessions.filter((s) => topWeightKg(s) != null);
  const pool = weighted.length > 0 ? weighted : sessions;
  // limelog#338: deload sessions are left out too, unless there is nothing else.
  const normal = pool.filter((s) => !s.deload);
  return normal.length > 0 ? normal : pool;
}

/** The sets at (within 3% of) the session's top weight: what the lift was
 *  judged on. Back-off sets at a lighter weight are left out. */
export function topSets(s: ExerciseSession): WorkingSet[] {
  const top = topWeightKg(s);
  if (top == null) return s.sets;
  return s.sets.filter((x) => (x.weightKg ?? 0) >= top * 0.97);
}

/** Whether the lifter stayed away from this lift for `minDays` or more at
 *  some point from day `from` to day `to`. Takes every session, the ones
 *  logged without a weight too: they say nothing about the load but show the
 *  lift was trained (limelog#322). */
export function awayFor(sessions: ExerciseSession[], from: string, to: string, minDays: number): boolean {
  let last = from;
  for (const s of sessions) {
    if (s.date <= last || s.date > to) continue;
    if (daysBetween(last, s.date) >= minDays) return true;
    last = s.date;
  }
  return daysBetween(last, to) >= minDays;
}

/** Whole days between two local 'YYYY-MM-DD' days. */
export function daysBetween(a: string, b: string): number {
  const n = (k: string) => {
    const [y, m, d] = k.split('-').map(Number);
    return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
  };
  return n(b) - n(a);
}
