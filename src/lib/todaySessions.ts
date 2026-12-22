// limelog#43: Today lists the ACTIVE phase's sessions for the weekday.
//
// Every SessionTemplate belongs to exactly one phase (`phaseId` is required,
// and PhaseList groups by it), so a block with a Saturday Push in both
// Accumulation and Intensification has two Saturday sessions. Today used to
// filter on the weekday alone and listed both, which offers the wrong
// phase's prescription a tap away from "Start".
import type { Phase, Program, SessionTemplate } from '@/types/program';
import type { SessionLog } from '@/types/logging';

/**
 * The phase the program is in, and the one after it, by orderIndex:
 * `activePhaseId` when it names one of the program's phases, else the first.
 *
 * v1.18.1 (LimeLog#73): one rule for Today, the reminders and advancePhase.
 * Today already fell back to the first phase for an activePhaseId naming no
 * phase (which deletePhase used to leave behind) and offered "Next phase",
 * while advancePhase refused to move from it, so the button did nothing.
 */
export function resolvePhase(
  program: Pick<Program, 'phases' | 'activePhaseId'> | null | undefined,
): { current: Phase | null; next: Phase | null } {
  if (!program || program.phases.length === 0) return { current: null, next: null };
  const sorted = [...program.phases].sort((a, b) => a.orderIndex - b.orderIndex);
  const idx = Math.max(0, sorted.findIndex((ph) => ph.id === program.activePhaseId));
  return { current: sorted[idx], next: sorted[idx + 1] ?? null };
}

/**
 * The sessions the current phase trains, with the fallback described on
 * sessionsForDay. v1.18.1 (LimeLog#73): the reminders are scheduled from this,
 * so they fire on the days Today offers a session, under that session's name.
 */
export function phaseSessions(
  program: (Pick<Program, 'sessions'> & Partial<Pick<Program, 'phases'>>) | null | undefined,
  currentPhaseId: string | null | undefined,
): SessionTemplate[] {
  if (!program) return [];
  // A session whose phase was deleted is kept only so History can name its
  // workouts (deletePhase); it is never offered or reminded about.
  // v1.22 (limelog#121): nor is one deleted while it had workouts (retired).
  // v1.24 (limelog#232): nor a one-off empty workout, which is not scheduled.
  const phaseIds = program.phases?.length ? new Set(program.phases.map((ph) => ph.id)) : null;
  const live = program.sessions.filter((s) => !s.retired && !s.oneOff && (!phaseIds || phaseIds.has(s.phaseId)));
  if (!currentPhaseId) return live;
  const mine = live.filter((s) => s.phaseId === currentPhaseId);
  return mine.length > 0 ? mine : live;
}

/**
 * Sessions to offer on `dayOfWeek`. `currentPhaseId` is the phase Today already
 * resolves (activePhaseId, else the lowest orderIndex).
 *
 * One deliberate fallback: if the current phase has no sessions on ANY day,
 * every phase's sessions for the weekday are offered, as before. That only
 * happens when a program was set up with its work in a later phase that was
 * never advanced to, and an empty Today would hide a workout the user built.
 */
export function sessionsForDay(
  program: (Pick<Program, 'sessions'> & Partial<Pick<Program, 'phases'>>) | null | undefined,
  dayOfWeek: number,
  currentPhaseId: string | null | undefined,
): SessionTemplate[] {
  return phaseSessions(program, currentPhaseId).filter((s) => s.dayOfWeek === dayOfWeek);
}

/**
 * The rep target each set of a finished workout was prescribed, for the deload
 * heuristic (missedRepRatio).
 *
 * v1.18.1 (LimeLog#73): the workout's own session template first. Targets used
 * to come from whichever session in ANY phase listed the exercise first, so an
 * Intensification squat at 3–5 was judged against Accumulation's 8–12, every
 * set "fell short", and the deload banner showed every Intensification week.
 * A workout whose template is gone falls back to the current phase's sessions.
 */
export function deloadTargetReps(
  program: Pick<Program, 'sessions'> | null | undefined,
  currentPhaseId: string | null | undefined,
): (log: Pick<SessionLog, 'sessionTemplateId' | 'exerciseSwaps'>, exerciseId: string) => string | undefined {
  const fallback = new Map<string, string>();
  for (const session of phaseSessions(program, currentPhaseId)) {
    for (const se of session.exercises) {
      if (!fallback.has(se.exerciseId)) fallback.set(se.exerciseId, se.targetReps);
    }
  }
  return (log, exerciseId) => {
    const own = program?.sessions.find((s) => s.id === log.sessionTemplateId);
    // A swapped slot's sets carry the substitute's id (lib/exerciseSwap.ts,
    // which is not imported here: it would pull the swap sheet's search code
    // into the startup chunk).
    const se = own?.exercises.find((x) => (log.exerciseSwaps?.[x.id] ?? x.exerciseId) === exerciseId);
    return se?.targetReps ?? fallback.get(exerciseId);
  };
}

export function isSameLocalDay(iso: string, now: Date): boolean {
  const d = new Date(iso);
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

/** The log a session card on Today shows: that session's, started today. */
export function todaysLog(logs: SessionLog[], sessionId: string, now: Date): SessionLog | undefined {
  return logs.find((l) => l.sessionTemplateId === sessionId && isSameLocalDay(l.loggedAt, now));
}

/**
 * Unfinished workouts that none of Today's session cards shows, newest first.
 *
 * v1.18.1 (LimeLog#74): a card only shows a log of one of TODAY's sessions
 * started TODAY, and Today is the only way into a workout. One begun at 23:50
 * dropped off at midnight, so it could not be finished, was never pushed and
 * never reached History. Cardio is logged already finished and never appears.
 *
 * Only the last week's, and one with no set done only for a day: these used
 * to vanish at midnight, so every Start tapped by mistake would otherwise sit
 * on Today for good. One reopened with Undo stays whatever its age: it is out
 * of History until it is finished or discarded (limelog#334).
 */
export const RESUME_WINDOW_MS = 7 * 24 * 3600 * 1000;
const EMPTY_LOG_WINDOW_MS = 24 * 3600 * 1000;

export function resumableLogs(logs: SessionLog[], todaySessions: SessionTemplate[], now: Date): SessionLog[] {
  const onCards = new Set(todaySessions.map((s) => todaysLog(logs, s.id, now)?.id));
  const age = (l: SessionLog) => now.getTime() - new Date(l.loggedAt).getTime();
  return logs
    .filter((l) => !l.finalizedAt && !l.activityType && !onCards.has(l.id))
    .filter((l) => l.firstFinishedAt !== undefined
      || (age(l) <= RESUME_WINDOW_MS && (age(l) <= EMPTY_LOG_WINDOW_MS || l.sets.some((s) => s.completed))))
    .sort((a, b) => new Date(b.loggedAt).getTime() - new Date(a.loggedAt).getTime());
}

const UNDO_WINDOW_MS = 24 * 3600 * 1000;

/**
 * limelog#319 — workouts finished in the last day that none of Today's session
 * cards shows: a one-off, one resumed from an earlier day, one finished just
 * before midnight. Their Undo has no other place, and a finished workout cannot
 * be opened to correct it (#298). One pulled from the cloud is undone on the
 * device that made it.
 */
export function recentlyFinished(logs: SessionLog[], todaySessions: SessionTemplate[], now: Date): SessionLog[] {
  const onCards = new Set(todaySessions.map((s) => todaysLog(logs, s.id, now)?.id));
  return logs
    .filter((l) => l.finalizedAt && !l.activityType && l.origin !== 'cloud' && !onCards.has(l.id)
      && now.getTime() - Date.parse(l.finalizedAt) <= UNDO_WINDOW_MS)
    .sort((a, b) => Date.parse(b.finalizedAt!) - Date.parse(a.finalizedAt!));
}

/**
 * v1.22 (limelog#120) — unfinished workouts that have aged out of the resume
 * window with at least one set done. Since v1.20 the first done set pushes the
 * workout, so the cloud, NCC and the user's other devices already count it as
 * done; on this device it could no longer be reached, finished or discarded.
 * logStore.finishStaleWorkouts finishes these quietly.
 */
export function staleUnfinishedLogs(logs: SessionLog[], now: Date): SessionLog[] {
  return logs.filter(
    (l) =>
      !l.finalizedAt &&
      // Reopened with Undo: the user is correcting it (limelog#334).
      !l.firstFinishedAt &&
      !l.activityType &&
      now.getTime() - new Date(l.loggedAt).getTime() > RESUME_WINDOW_MS &&
      l.sets.some((s) => s.completed),
  );
}

/**
 * v1.22 (limelog#147) — the workout the Layout pill shows: the newest
 * unfinished strength workout started within the last 6 hours. Older ones
 * (begun and forgotten) stay on Today's resume cards, not on every tab.
 */
const PILL_WINDOW_MS = 6 * 3600 * 1000;

export function activeWorkoutId(logs: SessionLog[], now: number): string | null {
  let best: SessionLog | null = null;
  for (const l of logs) {
    if (l.finalizedAt || l.activityType) continue;
    const at = new Date(l.loggedAt).getTime();
    if (!(now - at <= PILL_WINDOW_MS && at <= now + 60_000)) continue;
    if (!best || at > new Date(best.loggedAt).getTime()) best = l;
  }
  return best?.id ?? null;
}
