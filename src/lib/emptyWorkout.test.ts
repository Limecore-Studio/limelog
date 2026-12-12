import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { TFunction } from 'i18next';

// v1.22 (limelog#149, M part) — "Start an empty workout" from Today.

function storage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
  };
}
vi.stubGlobal('localStorage', storage());
// Never the real client: on Node 20 (CI) creating it throws (no WebSocket).
vi.mock('@/lib/supabase', () => ({ isNexusConfigured: false, supabase: {} }));
vi.mock('@capacitor/preferences', () => ({ Preferences: { get: async () => ({ value: null }), set: async () => {}, remove: async () => {} } }));
vi.mock('@/store/nexusStore', () => ({
  useNexusStore: { getState: () => ({ configured: false, syncEnabled: false, refreshPendingCount: () => {}, setLastPushAt: () => {} }) },
}));
const { useProgramStore } = await import('@/store/programStore');
const { useLogStore } = await import('@/store/logStore');
const { startEmptyWorkout, scheduleOneOff } = await import('./emptyWorkout');
const { sessionsForDay } = await import('./todaySessions');

const t = ((k: string) => k) as unknown as TFunction;
const friday = new Date(2026, 10, 20);
const programs = () => useProgramStore.getState().programs;

beforeEach(() => {
  vi.stubGlobal('localStorage', storage());
  useProgramStore.setState({ programs: [], activeProgram: null });
  useLogStore.setState({ sessionLogs: [] });
});

describe('startEmptyWorkout', () => {
  it('with no program: creates "My training" with a default phase, NOT active, and starts a one-off session for today', () => {
    const logId = startEmptyWorkout(t, friday);
    const [p] = programs();
    expect(p.name).toBe('today.emptyProgramName');
    expect(p.phases.map((ph) => [ph.name, ph.weekStart, ph.weekEnd])).toEqual([['program.defaultPhaseName', 1, 4]]);
    // limelog#232: a one-off does not switch Today to a program.
    expect(useProgramStore.getState().activeProgram).toBeNull();
    expect(p.sessions).toHaveLength(1);
    expect(p.sessions[0]).toMatchObject({ name: 'today.emptyWorkoutName', dayOfWeek: 5, exercises: [], oneOff: true });
    const log = useLogStore.getState().sessionLogs.find((l) => l.id === logId);
    expect(log).toMatchObject({ sessionTemplateId: p.sessions[0].id, programId: p.id, sets: [] });
  });

  it('with an active program: adds the session to it, in its current phase', () => {
    const p = useProgramStore.getState().createProgram({ name: 'Block', status: 'archived' });
    useProgramStore.getState().addPhase(p.id, { name: 'A', type: 'accumulation', orderIndex: 0, weekStart: 1, weekEnd: 4 });
    useProgramStore.getState().addPhase(p.id, { name: 'B', type: 'intensification', orderIndex: 1, weekStart: 5, weekEnd: 8 });
    const phaseB = programs()[0].phases[1].id;
    useProgramStore.getState().setActiveProgram(p.id);
    useProgramStore.setState({
      programs: programs().map((x) => ({ ...x, activePhaseId: phaseB })),
      activeProgram: { ...programs()[0], activePhaseId: phaseB },
    });
    startEmptyWorkout(t, friday);
    expect(programs()).toHaveLength(1);
    expect(programs()[0].sessions.map((s) => s.phaseId)).toEqual([phaseB]);
  });

  it('a second empty workout on another day reuses "My training"', () => {
    startEmptyWorkout(t, friday);
    startEmptyWorkout(t, new Date(2026, 10, 21));
    expect(programs()).toHaveLength(1);
    expect(programs()[0].sessions.map((s) => s.dayOfWeek)).toEqual([5, 6]);
    expect(useProgramStore.getState().activeProgram).toBeNull();
  });
});

// Review of #168: an empty workout that ends with nothing added must not leave
// a session (and "My training") behind, to be offered every week.
describe('an empty workout that ends with no exercise added', () => {
  const sessions = () => programs().flatMap((p) => p.sessions);

  it('discarded: its session and the "My training" it made are removed', () => {
    const logId = startEmptyWorkout(t, friday);
    useLogStore.getState().discardSession(logId);
    expect(programs()).toEqual([]);
    expect(useProgramStore.getState().activeProgram).toBeNull();
  });

  it('finished: the session is retired (History still names it), never offered again', () => {
    const logId = startEmptyWorkout(t, friday);
    useLogStore.getState().finalizeSession(logId);
    expect(sessions()).toHaveLength(1);
    expect(sessions()[0].retired).toBe(true);
    const active = useProgramStore.getState().activeProgram;
    expect(sessionsForDay(active, 5, active?.phases[0].id)).toEqual([]);
  });

  it('a pre-v1.24 empty start (no oneOff flag) with an exercise added stays scheduled, as planned', () => {
    const logId = startEmptyWorkout(t, friday);
    const sessionId = sessions()[0].id;
    useProgramStore.getState().updateSession(sessionId, { oneOff: undefined }); // as v1.22–v1.23 made it
    useProgramStore.getState().addSessionExercise(sessionId, { exerciseId: 'bench', orderIndex: 0, targetSets: 3, targetReps: '8-10' });
    useLogStore.getState().discardSession(logId);
    expect(sessions().map((s) => [s.id, !!s.retired, !!s.oneOff])).toEqual([[sessionId, false, false]]);
  });

  it('in the user’s own program: only the session goes, never the program or its other sessions', () => {
    const p = useProgramStore.getState().createProgram({ name: 'Block', status: 'archived' });
    useProgramStore.getState().addPhase(p.id, { name: 'A', type: 'accumulation', orderIndex: 0, weekStart: 1, weekEnd: 4 });
    useProgramStore.getState().setActiveProgram(p.id);
    const logId = startEmptyWorkout(t, friday);
    useLogStore.getState().discardSession(logId);
    expect(programs().map((x) => [x.name, x.sessions.length])).toEqual([['Block', 0]]);
  });
});


// limelog#232 (owner decision): a one-off empty workout leaves the week alone.
describe('a one-off empty workout', () => {
  const sessions = () => programs().flatMap((p) => p.sessions);
  const bench = { exerciseId: 'bench', orderIndex: 0, targetSets: 3, targetReps: '8-10' };
  function inActiveBlock() {
    const p = useProgramStore.getState().createProgram({ name: 'Block', status: 'archived' });
    useProgramStore.getState().addPhase(p.id, { name: 'A', type: 'accumulation', orderIndex: 0, weekStart: 1, weekEnd: 4 });
    useProgramStore.getState().setActiveProgram(p.id);
    return p.id;
  }
  const fridays = () => {
    const a = useProgramStore.getState().activeProgram;
    return sessionsForDay(a, 5, a?.phases[0].id);
  };

  it('finished with exercises is not scheduled: next Friday offers nothing, the workout stays for History', () => {
    inActiveBlock();
    const logId = startEmptyWorkout(t, friday);
    useProgramStore.getState().addSessionExercise(sessions()[0].id, bench);
    useLogStore.getState().finalizeSession(logId);
    expect(sessions()).toHaveLength(1);
    expect(sessions()[0]).toMatchObject({ oneOff: true });
    expect(sessions()[0].retired).toBeFalsy();
    expect(fridays()).toEqual([]);
    expect(useLogStore.getState().sessionLogs.find((l) => l.id === logId)?.finalizedAt).toBeTruthy();
  });

  it('"Add to program" makes it a normal Friday session', () => {
    inActiveBlock();
    const logId = startEmptyWorkout(t, friday);
    const id = sessions()[0].id;
    useProgramStore.getState().addSessionExercise(id, bench);
    useLogStore.getState().finalizeSession(logId);
    scheduleOneOff(id);
    expect(sessions()[0].oneOff).toBeUndefined();
    expect(fridays().map((s) => s.id)).toEqual([id]);
  });

  it('"Add to program" with no program activates the "My training" it was made in', () => {
    const logId = startEmptyWorkout(t, friday);
    const id = sessions()[0].id;
    useProgramStore.getState().addSessionExercise(id, bench);
    useLogStore.getState().finalizeSession(logId);
    expect(useProgramStore.getState().activeProgram).toBeNull();
    scheduleOneOff(id);
    expect(useProgramStore.getState().activeProgram?.name).toBe('today.emptyProgramName');
    expect(fridays().map((s) => s.id)).toEqual([id]);
  });

  it('ended with no exercise is taken back, as before: discarded → removed, finished → retired', () => {
    inActiveBlock();
    const a = startEmptyWorkout(t, friday);
    useLogStore.getState().discardSession(a);
    expect(sessions()).toEqual([]);
    const b = startEmptyWorkout(t, friday);
    useLogStore.getState().finalizeSession(b);
    expect(sessions().map((s) => !!s.retired)).toEqual([true]);
    expect(fridays()).toEqual([]);
  });

  it('discarded with exercises added: nothing names it any more, so it goes too', () => {
    const logId = startEmptyWorkout(t, friday);
    useProgramStore.getState().addSessionExercise(sessions()[0].id, bench);
    useLogStore.getState().discardSession(logId);
    expect(programs()).toEqual([]);
  });

  it('an empty start made before v1.24 is left scheduled (no silent unscheduling)', () => {
    inActiveBlock();
    const logId = startEmptyWorkout(t, friday);
    const id = sessions()[0].id;
    useProgramStore.getState().updateSession(id, { oneOff: undefined });
    useProgramStore.getState().addSessionExercise(id, bench);
    useLogStore.getState().finalizeSession(logId);
    expect(fridays().map((s) => s.id)).toEqual([id]);
  });
});
