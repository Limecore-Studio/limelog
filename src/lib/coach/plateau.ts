// ── v2 Coach (limelog#256) — plateaus and deloads ─────────────────────────
//
// A lift is stalled when its best estimated 1RM (reps, for a bodyweight lift)
// has not improved for the last 4 sessions, over at least two weeks, and the
// history is long enough to tell (5 sessions). "Improved" means within 1 % of
// the best counts as no change, so a rounding-sized wobble is not progress.
//
// The deload is a plain recipe: 10 % lighter, about 40 % fewer sets, stopping
// a few reps short for one session. After it, suggestNext brings the weight
// back (progression.ts, code 'rebuild'), and a deloaded session is never
// flagged as a plateau itself.
//
// The older stall flag on Today and Progress (three flat top weights,
// logStore.checkAndFlagStalls) is unchanged and independent of this.

import { estimate1RM } from '@/utils/oneRepMax';
import { daysBetween, topSets, topWeightKg, type ExerciseSession } from './history';
import { incrementKg, roundToStep } from './progression';

export const STALL_SESSIONS = 4;
export const MIN_SESSIONS = 5;
export const MIN_SPAN_DAYS = 14;
const SAME_AS_BEST = 0.99;
const DELOAD_PCT = 10;
/** A session this much lighter than the one before it counts as a deload. */
const DELOADED = 0.93;

/** The session's score: best estimated 1RM, or most reps for a bodyweight lift. */
export function sessionScore(s: ExerciseSession): number {
  let best = 0;
  for (const set of s.sets) {
    const v = set.weightKg != null ? (estimate1RM(set.weightKg, set.reps) ?? 0) : set.reps;
    if (v > best) best = v;
  }
  return best;
}

export interface Plateau {
  /** Sessions since the best one. */
  sessions: number;
  /** Days from that best session to the last one. */
  days: number;
  bestScore: number;
  lastScore: number;
  /** The recipe for one lighter session. weightKg is null for bodyweight. */
  deload: { weightKg: number | null; reps: number; sets: number; pct: number };
}

export function detectPlateau(
  sessions: ExerciseSession[],
  opts: { equipment: string; unit: 'kg' | 'lb'; plannedSets?: number | null },
): Plateau | null {
  const n = sessions.length;
  if (n < MIN_SESSIONS) return null;
  const scores = sessions.map(sessionScore);
  const best = Math.max(...scores);
  if (!(best > 0)) return null;
  // The first session that reached the best (within 1 %): everything after it
  // that did not beat it is the stall.
  const bestIdx = scores.findIndex((v) => v >= best * SAME_AS_BEST);
  const since = n - 1 - bestIdx;
  const span = daysBetween(sessions[bestIdx].date, sessions[n - 1].date);
  if (since < STALL_SESSIONS || span < MIN_SPAN_DAYS) return null;

  // A session already deloaded is the answer to a plateau, not a sign of one.
  const lastW = topWeightKg(sessions[n - 1]);
  const prevW = topWeightKg(sessions[n - 2]);
  if (lastW != null && prevW != null && lastW <= prevW * DELOADED) return null;

  const last = sessions[n - 1];
  const planned = opts.plannedSets && opts.plannedSets > 0 ? opts.plannedSets : topSets(last).length;
  const step = lastW != null ? incrementKg(opts.equipment, opts.unit, lastW) : 0;
  return {
    sessions: since,
    days: span,
    bestScore: best,
    lastScore: scores[n - 1],
    deload: {
      weightKg: lastW != null ? roundToStep(lastW * (1 - DELOAD_PCT / 100), step) : null,
      reps: Math.min(...topSets(last).map((x) => x.reps)),
      sets: Math.max(2, Math.ceil(planned * 0.6)),
      pct: DELOAD_PCT,
    },
  };
}
