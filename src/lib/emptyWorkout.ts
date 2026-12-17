// v1.22 (limelog#149, M part) — "Start an empty workout" from Today's empty
// state: log a lift without building a program first. Loaded on the tap.
//
// The workout page shows a session's exercises, so an empty workout is a
// session with none yet, in the active program, or else in "My training"
// (created with a default phase, NOT activated). v1.24 (limelog#232, owner
// decision): the session is a one-off. It is not scheduled, so it never
// shows on its weekday in Program or Today, and the program's week is as it
// was. Finishing it with exercises can opt in to "Add to program (every
// <weekday>)" (programStore.scheduleOneOff). Sessions made by empty starts
// before v1.24 have no oneOff flag and stay scheduled, as their users saw.
import type { TFunction } from 'i18next';
import { useProgramStore } from '@/store/programStore';
import { useLogStore } from '@/store/logStore';
import type { DayOfWeek } from '@/types/program';

/** Start it and return the new workout's id, to open. */
export function startEmptyWorkout(t: TFunction, today: Date = new Date()): string {
  const store = () => useProgramStore.getState();
  const name = t('today.emptyProgramName');
  let program = store().activeProgram ?? store().programs.find((p) => p.name === name) ?? null;
  if (!program) {
    program = store().createProgram({ name, status: 'archived', fromEmptyStart: true });
  }
  if (program.phases.length === 0) {
    store().addPhase(program.id, { name: t('program.defaultPhaseName'), type: 'accumulation', orderIndex: 0, weekStart: 1, weekEnd: 4 });
  }
  const current = store().programs.find((p) => p.id === program!.id)!;
  const phaseId = current.activePhaseId && current.phases.some((ph) => ph.id === current.activePhaseId)
    ? current.activePhaseId
    : [...current.phases].sort((a, b) => a.orderIndex - b.orderIndex)[0].id;
  store().addSession({
    phaseId,
    name: t('today.emptyWorkoutName'),
    dayOfWeek: today.getDay() as DayOfWeek,
    orderIndex: current.sessions.filter((s) => s.phaseId === phaseId).length,
    // Taken back if the workout ends with no exercise added (releaseEmptyStart).
    fromEmptyStart: true,
    oneOff: true,
  });
  const sessions = store().programs.find((p) => p.id === program!.id)!.sessions;
  const session = sessions[sessions.length - 1];
  return useLogStore.getState().startSession(session.id, program.id).id;
}

/** limelog#232: "Add to program (every <weekday>)" at the end of a one-off
 *  workout. Its program becomes the active one only when there is none: the
 *  "My training" a one-off makes is not activated until it schedules. Here,
 *  not in the store, so it stays out of the startup chunk. */
export function scheduleOneOff(sessionId: string): void {
  const store = useProgramStore.getState();
  const prog = store.programs.find((p) => p.sessions.some((s) => s.id === sessionId));
  if (!prog) return;
  store.updateSession(sessionId, { oneOff: undefined });
  if (!useProgramStore.getState().activeProgram) store.setActiveProgram(prog.id);
}
