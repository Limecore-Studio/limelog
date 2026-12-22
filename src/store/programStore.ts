import { create } from 'zustand';
import { storage } from '@/utils/storage';
import { generateId } from '@/utils/helpers';
import type { Exercise, Program, Phase, SessionTemplate, SessionExercise, WorkoutTemplate } from '@/types/program';
import { resolvePhase } from '@/lib/todaySessions';

// v1.21 (LimeLog#116): the built-in library seeds an empty install once, so it
// loads on demand instead of in every launch's startup bundle (14 KiB). The
// seed lands a moment after the store is created; anything that filled the
// library meanwhile wins and the seed is skipped.
function seedExercisesIfEmpty(stored: Exercise[]): Exercise[] {
  if (stored.length === 0) void seedBuiltinExercises();
  return stored;
}

export async function seedBuiltinExercises(): Promise<void> {
  const { BUILTIN_EXERCISES } = await import('@/data/builtinExercises');
  if (storage.getExercises().length > 0 || useProgramStore.getState().exercises.length > 0) return;
  const seeded = BUILTIN_EXERCISES.map((e) => ({ ...e, id: generateId() }));
  storage.setExercises(seeded);
  useProgramStore.setState({ exercises: seeded });
}

interface ProgramStore {
  programs: Program[];
  exercises: Exercise[];
  activeProgram: Program | null;
  workoutTemplates: WorkoutTemplate[];

  // Exercise CRUD
  addExercise: (e: Omit<Exercise, 'id'>) => Exercise;
  updateExercise: (id: string, updates: Partial<Exercise>) => void;
  /** `keep`: still referenced by a program or a logged workout, so it is
   *  archived rather than removed (limelog#122). */
  deleteExercise: (id: string, keep?: boolean) => void;

  // Program CRUD
  createProgram: (p: Omit<Program, 'id' | 'createdAt' | 'phases' | 'sessions' | 'userId'>) => Program;
  updateProgram: (id: string, updates: Partial<Pick<Program, 'name' | 'description' | 'status'>>) => void;
  deleteProgram: (id: string) => void;
  setActiveProgram: (id: string) => void;
  /** Archive the active program, leaving none active. The only way back out of
   *  "active": `setActiveProgram` could move the flag between programs but
   *  never clear it, so a user with a single program was stuck with it. */
  deactivateProgram: (id: string) => void;

  // Phase CRUD
  addPhase: (programId: string, p: Omit<Phase, 'id' | 'programId'>) => void;
  updatePhase: (programId: string, phaseId: string, updates: Partial<Phase>) => void;
  /** `keepSessionIds`: sessions of the phase that have workouts logged. They
   *  stay (never offered or reminded about) so History can still name them. */
  deletePhase: (programId: string, phaseId: string, keepSessionIds?: ReadonlySet<string>) => void;
  /** Advance the program's `activePhaseId` to the next phase by orderIndex.
   *  No-ops if already on the last phase. Returns the new active phase or
   *  null if no advance happened (useful for UI flash messaging). */
  advancePhase: (programId: string) => Phase | null;

  // Session CRUD
  addSession: (s: Omit<SessionTemplate, 'id' | 'exercises'>) => void;
  updateSession: (id: string, updates: Partial<SessionTemplate>) => void;
  /** `keep`: the session has workouts logged, so it is retired rather than
   *  removed (limelog#121). */
  deleteSession: (id: string, keep?: boolean) => void;
  /** v1.22 (limelog#149) — after a workout of `sessionId` is discarded or
   *  finished: a session "Start an empty workout" made that still has no
   *  exercises goes again (retired instead when `hasWorkouts`, so History
   *  keeps its name), and a program it made goes with its last session. */
  releaseEmptyStart: (sessionId: string, hasWorkouts: boolean) => void;

  // SessionExercise CRUD
  addSessionExercise: (sessionId: string, e: Omit<SessionExercise, 'id' | 'sessionId'>) => void;
  updateSessionExercise: (sessionId: string, exId: string, updates: Partial<SessionExercise>) => void;
  removeSessionExercise: (sessionId: string, exId: string) => void;
  reorderSessionExercises: (sessionId: string, orderedIds: string[]) => void;

  // Workout Template CRUD
  saveAsTemplate: (name: string, session: SessionTemplate) => WorkoutTemplate;
  deleteWorkoutTemplate: (id: string) => void;
  applyTemplate: (sessionId: string, templateId: string) => void;
}

export const useProgramStore = create<ProgramStore>((set, get) => ({
  programs: storage.getPrograms(),
  exercises: seedExercisesIfEmpty(storage.getExercises()),
  activeProgram: storage.getPrograms().find((p) => p.status === 'active') ?? null,
  workoutTemplates: storage.getWorkoutTemplates(),

  addExercise: (e) => {
    // v1.22 (limelog#122) — re-adding an archived exercise brings the same row
    // back, so its history links up again instead of a new id starting over.
    const archived = get().exercises.find((x) => x.archived && x.name === e.name);
    if (archived) {
      const back: Exercise = { ...archived, archived: undefined };
      const exercises = get().exercises.map((x) => (x.id === archived.id ? back : x));
      storage.setExercises(exercises);
      set({ exercises });
      return back;
    }
    const exercise: Exercise = { ...e, id: generateId() };
    const exercises = [...get().exercises, exercise];
    storage.setExercises(exercises);
    set({ exercises });
    return exercise;
  },

  updateExercise: (id, updates) => {
    const exercises = get().exercises.map((e) => (e.id === id ? { ...e, ...updates } : e));
    storage.setExercises(exercises);
    set({ exercises });
  },

  deleteExercise: (id, keep) => {
    const exercises = keep
      ? get().exercises.map((e) => (e.id === id ? { ...e, archived: true } : e))
      : get().exercises.filter((e) => e.id !== id);
    storage.setExercises(exercises);
    set({ exercises });
  },

  createProgram: (p) => {
    const program: Program = {
      ...p,
      id: generateId(),
      userId: 'local',
      phases: [],
      sessions: [],
      createdAt: new Date().toISOString(),
    };
    const programs = [...get().programs, program];
    storage.setPrograms(programs);
    set({ programs });
    return program;
  },

  updateProgram: (id, updates) => {
    const programs = get().programs.map((p) => (p.id === id ? { ...p, ...updates } : p));
    storage.setPrograms(programs);
    const activeProgram = programs.find((p) => p.status === 'active') ?? null;
    set({ programs, activeProgram });
  },

  deleteProgram: (id) => {
    const programs = get().programs.filter((p) => p.id !== id);
    storage.setPrograms(programs);
    const activeProgram = programs.find((p) => p.status === 'active') ?? null;
    set({ programs, activeProgram });
  },

  setActiveProgram: (id) => {
    const programs = get().programs.map((p) => ({
      ...p,
      status: p.id === id ? ('active' as const) : ('archived' as const),
    }));
    storage.setPrograms(programs);
    const activeProgram = programs.find((p) => p.id === id) ?? null;
    set({ programs, activeProgram });
  },

  // Archives just this program. Deliberately narrow: it does not promote
  // another program in its place, because "I am taking a break" and "I am
  // switching programs" are different intents and `setActiveProgram` already
  // covers the second one. Logged sessions are untouched — archiving a program
  // hides it from Today, it does not erase the training that happened under it.
  deactivateProgram: (id) => {
    const programs = get().programs.map((p) =>
      p.id === id ? { ...p, status: 'archived' as const } : p,
    );
    storage.setPrograms(programs);
    set({ programs, activeProgram: programs.find((p) => p.status === 'active') ?? null });
  },

  addPhase: (programId, p) => {
    const phase: Phase = { ...p, id: generateId(), programId };
    const programs = get().programs.map((prog) =>
      prog.id === programId ? { ...prog, phases: [...prog.phases, phase] } : prog
    );
    storage.setPrograms(programs);
    set({ programs, activeProgram: programs.find((p) => p.status === 'active') ?? null });
  },

  updatePhase: (programId, phaseId, updates) => {
    const programs = get().programs.map((prog) =>
      prog.id === programId
        ? { ...prog, phases: prog.phases.map((ph) => (ph.id === phaseId ? { ...ph, ...updates } : ph)) }
        : prog
    );
    storage.setPrograms(programs);
    set({ programs, activeProgram: programs.find((p) => p.status === 'active') ?? null });
  },

  // v1.18.1 (LimeLog#73): the phase's sessions go with it, as the editor shows
  // them inside it. They used to stay behind invisible, still scheduling
  // reminders. And an activePhaseId naming it moves to the phase after it (the
  // one before, if it was the last) rather than dangling.
  deletePhase: (programId, phaseId, keepSessionIds) => {
    const programs = get().programs.map((prog) => {
      if (prog.id !== programId) return prog;
      const phases = prog.phases.filter((ph) => ph.id !== phaseId);
      const sessions = prog.sessions.filter((s) => s.phaseId !== phaseId || keepSessionIds?.has(s.id));
      if (prog.activePhaseId !== phaseId) return { ...prog, phases, sessions };
      const sorted = [...prog.phases].sort((a, b) => a.orderIndex - b.orderIndex);
      const i = sorted.findIndex((ph) => ph.id === phaseId);
      return { ...prog, phases, sessions, activePhaseId: (sorted[i + 1] ?? sorted[i - 1])?.id };
    });
    storage.setPrograms(programs);
    set({ programs, activeProgram: programs.find((p) => p.status === 'active') ?? null });
  },

  advancePhase: (programId) => {
    // The same resolution Today shows "Next phase" from (v1.18.1, LimeLog#73),
    // so an activePhaseId naming no phase advances from the first phase, as
    // Today displays it, instead of the button doing nothing.
    const next = resolvePhase(get().programs.find((p) => p.id === programId)).next;
    if (!next) return null;
    const programs = get().programs.map((p) =>
      p.id === programId ? { ...p, activePhaseId: next.id } : p
    );
    storage.setPrograms(programs);
    set({ programs, activeProgram: programs.find((p) => p.status === 'active') ?? null });
    return next;
  },

  addSession: (s) => {
    const session: SessionTemplate = { ...s, id: generateId(), exercises: [] };
    const programs = get().programs.map((prog) =>
      prog.phases.some((ph) => ph.id === s.phaseId)
        ? { ...prog, sessions: [...prog.sessions, session] }
        : prog
    );
    storage.setPrograms(programs);
    set({ programs, activeProgram: programs.find((p) => p.status === 'active') ?? null });
  },

  updateSession: (id, updates) => {
    const programs = get().programs.map((prog) => ({
      ...prog,
      sessions: prog.sessions.map((s) => (s.id === id ? { ...s, ...updates } : s)),
    }));
    storage.setPrograms(programs);
    set({ programs, activeProgram: programs.find((p) => p.status === 'active') ?? null });
  },

  deleteSession: (id, keep) => {
    const programs = get().programs.map((prog) => ({
      ...prog,
      sessions: keep
        ? prog.sessions.map((s) => (s.id === id ? { ...s, retired: true } : s))
        : prog.sessions.filter((s) => s.id !== id),
    }));
    storage.setPrograms(programs);
    set({ programs, activeProgram: programs.find((p) => p.status === 'active') ?? null });
  },

  releaseEmptyStart: (sessionId, hasWorkouts) => {
    const prog = get().programs.find((p) => p.sessions.some((s) => s.id === sessionId));
    const session = prog?.sessions.find((s) => s.id === sessionId);
    // An exercise added keeps the session: as planned for an old (scheduled)
    // empty start, and for a one-off whose workout is still kept (finished,
    // or another workout names it). A one-off left with no workout goes
    // (limelog#232).
    if (!prog || !session?.fromEmptyStart || (session.exercises.length > 0 && (!session.oneOff || hasWorkouts))) return;
    get().deleteSession(sessionId, hasWorkouts);
    const left = get().programs.find((p) => p.id === prog.id);
    if (left?.fromEmptyStart && left.sessions.length === 0) get().deleteProgram(left.id);
  },

  addSessionExercise: (sessionId, e) => {
    const ex: SessionExercise = { ...e, id: generateId(), sessionId };
    const programs = get().programs.map((prog) => ({
      ...prog,
      sessions: prog.sessions.map((s) =>
        // limelog#299: after deletions a count is no longer past the last
        // number, and the new exercise would sort above the existing ones.
        s.id === sessionId
          ? { ...s, exercises: [...s.exercises, { ...ex, orderIndex: s.exercises.reduce((n, x) => Math.max(n, x.orderIndex + 1), ex.orderIndex) }] }
          : s
      ),
    }));
    storage.setPrograms(programs);
    set({ programs, activeProgram: programs.find((p) => p.status === 'active') ?? null });
  },

  updateSessionExercise: (sessionId, exId, updates) => {
    const programs = get().programs.map((prog) => ({
      ...prog,
      sessions: prog.sessions.map((s) =>
        s.id === sessionId
          ? { ...s, exercises: s.exercises.map((e) => (e.id === exId ? { ...e, ...updates } : e)) }
          : s
      ),
    }));
    storage.setPrograms(programs);
    set({ programs, activeProgram: programs.find((p) => p.status === 'active') ?? null });
  },

  removeSessionExercise: (sessionId, exId) => {
    const programs = get().programs.map((prog) => ({
      ...prog,
      sessions: prog.sessions.map((s) =>
        s.id === sessionId ? { ...s, exercises: s.exercises.filter((e) => e.id !== exId) } : s
      ),
    }));
    storage.setPrograms(programs);
    set({ programs, activeProgram: programs.find((p) => p.status === 'active') ?? null });
  },

  reorderSessionExercises: (sessionId, orderedIds) => {
    const programs = get().programs.map((prog) => ({
      ...prog,
      sessions: prog.sessions.map((s) => {
        if (s.id !== sessionId) return s;
        const reordered = orderedIds
          .map((id, i) => {
            const ex = s.exercises.find((e) => e.id === id);
            return ex ? { ...ex, orderIndex: i } : null;
          })
          .filter(Boolean) as SessionExercise[];
        return { ...s, exercises: reordered };
      }),
    }));
    storage.setPrograms(programs);
    set({ programs, activeProgram: programs.find((p) => p.status === 'active') ?? null });
  },

  saveAsTemplate: (name, session) => {
    const template: WorkoutTemplate = {
      id: generateId(),
      name,
      createdAt: new Date().toISOString(),
      exercises: session.exercises.map((se) => ({
        exerciseId: se.exerciseId,
        orderIndex: se.orderIndex,
        targetSets: se.targetSets,
        targetReps: se.targetReps,
        targetRpe: se.targetRpe,
        targetWeight: se.targetWeight,
        restSeconds: se.restSeconds,
        notes: se.notes,
      })),
    };
    const workoutTemplates = [...get().workoutTemplates, template];
    storage.setWorkoutTemplates(workoutTemplates);
    set({ workoutTemplates });
    return template;
  },

  deleteWorkoutTemplate: (id) => {
    const workoutTemplates = get().workoutTemplates.filter((t) => t.id !== id);
    storage.setWorkoutTemplates(workoutTemplates);
    set({ workoutTemplates });
  },

  applyTemplate: (sessionId, templateId) => {
    const template = get().workoutTemplates.find((t) => t.id === templateId);
    if (!template) return;
    const newExercises: SessionExercise[] = template.exercises.map((te) => ({
      ...te,
      id: generateId(),
      sessionId,
    }));
    const programs = get().programs.map((prog) => ({
      ...prog,
      sessions: prog.sessions.map((s) =>
        s.id === sessionId ? { ...s, exercises: newExercises } : s
      ),
    }));
    storage.setPrograms(programs);
    set({ programs, activeProgram: programs.find((p) => p.status === 'active') ?? null });
  },
}));
