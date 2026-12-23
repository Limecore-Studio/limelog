// ── v2 Coach (limelog#256) — plateaus and deloads ─────────────────────────
//
// A lift is stalled when nothing has got better for the last 4 sessions, over
// at least two weeks, and the history is long enough to tell (5 sessions).
// "Better" means a session no earlier one matches: more weight, or more reps
// (on the weakest set, or in total) at that weight or above. Adding weight and
// dropping back to the bottom of the range is progress, at any rep range
// (limelog#272: an estimated 1RM falls after each jump and stops at 12 reps).
//
// The count starts again after a lighter session (a deload, a back-off) or a
// break, so the lifter gets several normal sessions to build up (limelog#273).
//
// The deload is a plain recipe: 10 % lighter, about 40 % fewer sets, stopping
// a few reps short for one session. After it, suggestNext brings the weight
// back (progression.ts, code 'rebuild').
//
// The older stall flag on Today and Progress (three flat top weights,
// logStore.checkAndFlagStalls) is unchanged and independent of this.

import { awayFor, daysBetween, loadedSessions, topSets, topWeightKg, type ExerciseSession } from './history';
import { BREAK_DAYS, incrementKg, lighterKg, type RepRange } from './progression';

export const STALL_SESSIONS = 4;
export const MIN_SESSIONS = 5;
export const MIN_SPAN_DAYS = 14;
const DELOAD_PCT = 10;
/** A session this much lighter than the one before it starts the count again. */
const LIGHTER = 0.97;
const SAME_WEIGHT = 0.995;

interface Mark {
  /** Top weight; 0 for a bodyweight session. */
  weight: number;
  /** Fewest and total reps of the top sets. */
  min: number;
  total: number;
  sets: number;
}

function mark(s: ExerciseSession): Mark {
  const reps = topSets(s).map((x) => x.reps);
  return {
    weight: topWeightKg(s) ?? 0,
    min: Math.min(...reps),
    total: reps.reduce((a, b) => a + b, 0),
    sets: s.doneSets ?? s.sets.length,
  };
}

/** Whether `cur`, after `prev`, is a fresh start rather than a step on from it. */
function restarts(prev: ExerciseSession, cur: ExerciseSession, all: ExerciseSession[]): boolean {
  if (awayFor(all, prev.date, cur.date, BREAK_DAYS)) return true;
  // A deload phase in between.
  if (all.some((s) => s.deload && s.moment > prev.moment && s.moment < cur.moment)) return true;
  const a = mark(prev);
  const b = mark(cur);
  if (b.weight > 0 && b.weight <= a.weight * LIGHTER) return true;
  // A deload that could not go lighter: fewer sets (and, without a load, reps).
  if (a.sets >= 3 && b.sets <= Math.ceil(a.sets * 0.6)) return true;
  return b.weight === 0 && a.weight === 0 && b.min <= a.min * 0.75;
}

export interface Plateau {
  /** Sessions since the last one that got better. */
  sessions: number;
  /** Days from that session to the last one. */
  days: number;
  /** The recipe for one lighter session. weightKg is null for bodyweight. */
  deload: { weightKg: number | null; reps: number; sets: number; pct: number };
}

export function detectPlateau(
  history: ExerciseSession[],
  opts: {
    equipment: string;
    unit: 'kg' | 'lb';
    plannedSets?: number | null;
    range?: RepRange | null;
    /** Local 'YYYY-MM-DD'; a lift not trained for weeks is not "stalled". */
    today?: string;
  },
): Plateau | null {
  const sessions = loadedSessions(history, opts.equipment);
  const n = sessions.length;
  if (n < MIN_SESSIONS) return null;
  const last = sessions[n - 1];
  if (opts.today && awayFor(history, last.date, opts.today, BREAK_DAYS)) return null;
  // Deloaded since: not the moment to call for another (limelog#338).
  if (history.some((s) => s.deload && s.moment > last.moment)) return null;

  let progress = 0;
  let marks = [mark(sessions[0])];
  // limelog#352: `restarts` is given only the sessions between the two, so a
  // long history is not scanned from its start for every step.
  let from = history.indexOf(sessions[0]);
  for (let i = 1; i < n; i++) {
    const m = mark(sessions[i]);
    const to = history.indexOf(sessions[i], from);
    const between = history.slice(from, to + 1);
    from = to;
    if (restarts(sessions[i - 1], sessions[i], between)) {
      progress = i;
      marks = [m];
      continue;
    }
    const matched = marks.some((e) => e.weight >= m.weight * SAME_WEIGHT && e.min >= m.min && e.total >= m.total);
    if (!matched) progress = i;
    marks.push(m);
  }
  const since = n - 1 - progress;
  const span = daysBetween(sessions[progress].date, last.date);
  if (since < STALL_SESSIONS || span < MIN_SPAN_DAYS) return null;

  const W = topWeightKg(last);
  const tops = topSets(last);
  const planned = opts.plannedSets && opts.plannedSets > 0 ? opts.plannedSets : tops.length;
  const minR = Math.min(...tops.map((x) => x.reps));
  // Without a load, "stopping a few reps short" is the only way to go lighter.
  let reps = W != null ? minR : Math.max(1, Math.floor(minR * 0.75));
  if (W != null && opts.range) reps = Math.max(reps, opts.range.min);
  return {
    sessions: since,
    days: span,
    deload: {
      weightKg: W != null ? lighterKg(W, DELOAD_PCT, incrementKg(opts.equipment, opts.unit, W)) : null,
      reps,
      sets: Math.max(2, Math.ceil(planned * 0.6)),
      pct: DELOAD_PCT,
    },
  };
}
