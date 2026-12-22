import { create } from 'zustand';
import { storage } from '@/utils/storage';
import { generateId } from '@/utils/helpers';
import type { SessionLog, SetLog, VerticalJumpLog, StallFlag, StallFlagType, SessionMood, ExercisePR, CardioActivity } from '@/types/logging';
import { useProgramStore } from '@/store/programStore';
import { useNexusStore } from '@/store/nexusStore';
import { mapSessionLogToNexus } from '@/lib/nexusSync';
import { enqueue as outboxEnqueue, cancel as outboxCancel } from '@/lib/outbox';
import { detectNewPRs, currentPR, rebuildPRs } from '@/lib/prDetection';
import { staleUnfinishedLogs } from '@/lib/todaySessions';

interface LogStore {
  sessionLogs: SessionLog[];
  jumpLogs: VerticalJumpLog[];
  stallFlags: StallFlag[];
  // v1.6 — append-only Personal Records (one row per achievement).
  exercisePRs: ExercisePR[];
  // PRs detected on the most recent finalize, awaiting the celebration modal.
  // null when there's nothing to celebrate. Cleared by clearCelebratedPRs.
  lastCelebratedPRs: ExercisePR[] | null;

  // Session logging
  startSession: (sessionTemplateId: string, programId: string) => SessionLog;
  /** v1.9 (Item 4) — log a finished cardio activity in one step. */
  logCardio: (input: {
    activityType: CardioActivity;
    durationSeconds: number;
    /** Metres. Omit for activities where distance means nothing. */
    distanceMeters?: number;
    notes?: string;
    /** ISO timestamp; defaults to now. Lets the user log yesterday's run. */
    when?: string;
  }) => SessionLog;
  updateSessionNote: (logId: string, notes: string) => void;
  setPerceivedFatigue: (logId: string, fatigue: number) => void;
  setSessionDebrief: (
    logId: string,
    debrief: {
      raw: string;
      rpe: number | null;
      painFlags: string[];
      mood: SessionMood | null;
      noteSummary: string;
    } | null,
  ) => void;
  /** `at` dates the finish (defaults to now); `quiet` skips the PR
   *  celebration. Both for workouts finished on the user's behalf. */
  finalizeSession: (logId: string, opts?: { at?: string; quiet?: boolean }) => void;
  /** v1.22 (limelog#120) — finish unfinished workouts with sets done that have
   *  aged out of the resume window. Returns how many. */
  finishStaleWorkouts: (now?: Date) => number;
  unfinalizeSession: (logId: string) => void;
  discardSession: (logId: string) => void;

  // v1.7 (BUG-6) — recovery hydrate. Insert reconstructed cloud sessions whose
  // id is neither present locally nor tombstoned by a prior discard. Never
  // overwrites or deletes a local session. Returns the count actually inserted.
  recoverSessions: (incoming: SessionLog[]) => number;

  // Set logging
  /** Returns the set that was added (v1.22, limelog#151: a ghost row ticked
   *  done completes the set it just created). */
  logSet: (logId: string, set: Omit<SetLog, 'id' | 'sessionLogId'>) => SetLog;
  updateSet: (logId: string, setId: string, updates: Partial<SetLog>) => void;
  deleteSet: (logId: string, setId: string) => void;
  /** v1.15 Item 8 — use `toExerciseId` for one programmed slot in this
   *  workout only. Passing the programmed exercise clears the swap. */
  swapExercise: (logId: string, sessionExerciseId: string, programmedExerciseId: string, toExerciseId: string) => void;

  // Jump logging
  logJump: (j: Omit<VerticalJumpLog, 'id'>) => void;
  deleteJump: (id: string) => void;

  // Stall flags
  checkAndFlagStalls: (exerciseId: string) => void;
  resolveFlag: (flagId: string, action: StallFlag['resolutionAction']) => void;

  // PRs
  clearCelebratedPRs: () => void;
  currentPRFor: (exerciseId: string) => ExercisePR | null;
  prHistoryFor: (exerciseId: string) => ExercisePR[];
  prsForSession: (sessionId: string) => ExercisePR[];

  // Selectors
  getSetsForExercise: (exerciseId: string) => SetLog[];
  getLastSessionLog: (sessionTemplateId: string) => SessionLog | null;
}

// v1.18.1 (LimeLog#72) — a PR belongs to the finished workout it was detected
// in. Undo reopens that workout and Discard deletes it, so both retract its
// PRs: dropped here and deleted upstream. They used to stay for good, so a
// typo'd 1000 kg fixed after Undo, or a discarded workout, left a phantom PR
// that every later lift was measured against. Finishing again detects them
// afresh against the PRs that remain. currentPR is derived from the rows, so it
// falls back to the best remaining one by itself.
function retractSessionPRs(logId: string): void {
  const { exercisePRs, lastCelebratedPRs } = useLogStore.getState();
  const gone = exercisePRs.filter((p) => p.sessionId === logId);
  if (gone.length === 0) return;
  const kept = exercisePRs.filter((p) => p.sessionId !== logId);
  storage.setExercisePRs(kept);
  useLogStore.setState({
    exercisePRs: kept,
    lastCelebratedPRs: lastCelebratedPRs?.some((p) => p.sessionId === logId) ? null : lastCelebratedPRs,
  });
  // An insert still queued is dropped whatever the sync setting.
  const ids = new Set(gone.map((p) => p.id));
  outboxCancel('upsert_exercise_pr', (p) => ids.has(p.id));
  // v1.22 (limelog#127) — signed in, whatever the sync setting, as for the
  // discard tombstone: a retraction undoes what may already be upstream.
  const nexus = useNexusStore.getState();
  if (!nexus.configured || !nexus.userId) return;
  for (const pr of gone) outboxEnqueue('delete_exercise_pr', { id: pr.id });
  nexus.refreshPendingCount();
}

// v1.20 (LimeLog#110 item 1) — a workout in progress is pushed as its sets are
// logged. The machinery is in lib/livePush.ts, loaded on the first logged set
// to keep it out of the startup bundle; until then there is nothing to cancel.
let livePush: typeof import('@/lib/livePush') | null = null;

function scheduleLivePush(logId: string): void {
  if (livePush) { livePush.schedule(logId); return; }
  void import('@/lib/livePush').then((m) => { livePush = m; m.schedule(logId); });
}

function cancelLivePush(logId: string): void {
  livePush?.cancel(logId);
}

const prName = (id: string) =>
  useProgramStore.getState().exercises.find((e) => e.id === id)?.name ??
  (id.startsWith('rec:') ? id.slice(4).replace(/-/g, ' ') : 'Exercise');

const prPayload = ({ id, exerciseId, exerciseName, weightKg, reps, oneRepMaxKg, sessionId, date }: ExercisePR) =>
  ({ id, exerciseId, exerciseName, weightKg, reps, oneRepMaxKg, sessionId, date });

// limelog#297 — a record that was never written because a wrong, higher one
// stood in its way. Once that one is gone, the finished workouts are replayed
// for those exercises (one at a time: a workout with a record on another lift
// may still lack this one). Nothing is celebrated. Rows for workouts done on
// this device go upstream; the cloud has its own for the ones it gave back.
function restorePRs(exerciseIds: string[]): void {
  const { sessionLogs, exercisePRs } = useLogStore.getState();
  const added = [...new Set(exerciseIds)].flatMap((id) => rebuildPRs(
    sessionLogs.map((l) => ({ ...l, sets: l.sets.filter((s) => s.exerciseId === id) })),
    exercisePRs.filter((p) => p.exerciseId === id), prName, generateId,
  ));
  if (added.length === 0) return;
  storage.setExercisePRs([...added, ...exercisePRs]);
  useLogStore.setState({ exercisePRs: [...added, ...exercisePRs] });
  const nexus = useNexusStore.getState();
  if (!nexus.configured || !nexus.syncEnabled) return;
  const theirs = new Set(sessionLogs.filter((l) => l.origin === 'cloud').map((l) => l.id));
  for (const pr of added) if (!theirs.has(pr.sessionId)) outboxEnqueue('upsert_exercise_pr', prPayload(pr));
  nexus.refreshPendingCount();
}

/** v1.20 — whether two versions of a cloud-made workout differ. Both come from
 *  the same mapping (nexusRecovery.ts), so their keys are in the same order. */
function sameLog(a: SessionLog, b: SessionLog): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export const useLogStore = create<LogStore>((set, get) => ({
  sessionLogs: storage.getSessionLogs(),
  jumpLogs: storage.getJumpLogs(),
  stallFlags: storage.getStallFlags(),
  exercisePRs: storage.getExercisePRs(),
  lastCelebratedPRs: null,

  startSession: (sessionTemplateId, programId) => {
    const log: SessionLog = {
      id: generateId(),
      sessionTemplateId,
      programId,
      loggedAt: new Date().toISOString(),
      perceivedFatigue: null,
      sets: [],
    };
    const sessionLogs = [log, ...get().sessionLogs];
    storage.setSessionLogs(sessionLogs);
    set({ sessionLogs });
    return log;
  },

  // v1.9 (Item 4) — cardio is logged after the fact, not lived through, so
  // there is no in-progress state to enter: one form, one save.
  //
  // It creates the log and then calls the ordinary `finalizeSession` rather
  // than writing its own push. That path already owns persistence, the Nexus
  // payload mapping and the outbox enqueue; duplicating it here would mean two
  // places to fix the next time the sync contract moves. PR detection runs and
  // finds nothing, which is correct — a run has no sets to set a record on.
  logCardio: ({ activityType, durationSeconds, distanceMeters, notes, when }) => {
    const at = when ?? new Date().toISOString();
    const log: SessionLog = {
      id: generateId(),
      activityType,
      durationSeconds,
      distanceMeters,
      loggedAt: at,
      perceivedFatigue: null,
      notes,
      sets: [],
    };
    const sessionLogs = [log, ...get().sessionLogs];
    storage.setSessionLogs(sessionLogs);
    set({ sessionLogs });
    get().finalizeSession(log.id);
    return log;
  },

  updateSessionNote: (logId, notes) => {
    const sessionLogs = get().sessionLogs.map((l) => (l.id === logId ? { ...l, notes } : l));
    storage.setSessionLogs(sessionLogs);
    set({ sessionLogs });
  },

  setPerceivedFatigue: (logId, fatigue) => {
    const sessionLogs = get().sessionLogs.map((l) =>
      l.id === logId ? { ...l, perceivedFatigue: fatigue } : l
    );
    storage.setSessionLogs(sessionLogs);
    set({ sessionLogs });
  },

  // v1.4 — store the analysed AI debrief on the session (before finalize, so
  // finalizeSession's push picks it up). Passing null clears it.
  setSessionDebrief: (logId, debrief) => {
    const sessionLogs = get().sessionLogs.map((l) =>
      l.id === logId
        ? {
            ...l,
            aiDebriefRaw: debrief?.raw ?? null,
            aiRpe: debrief?.rpe ?? null,
            aiPainFlags: debrief?.painFlags ?? null,
            aiMood: debrief?.mood ?? null,
            aiNoteSummary: debrief?.noteSummary ?? null,
          }
        : l
    );
    storage.setSessionLogs(sessionLogs);
    set({ sessionLogs });
  },

  finalizeSession: (logId, opts) => {
    cancelLivePush(logId);
    const now = new Date().toISOString();
    const sessionLogs = get().sessionLogs.map((l) =>
      // limelog#333: finished again after Undo, it stays when it was done.
      l.id === logId ? { ...l, finalizedAt: opts?.at ?? l.firstFinishedAt ?? now } : l
    );
    storage.setSessionLogs(sessionLogs);
    set({ sessionLogs });

    const finalizedLog = sessionLogs.find((l) => l.id === logId);
    if (!finalizedLog) return;
    // v1.22 (limelog#149): an empty workout finished with nothing added does
    // not leave a session behind to be offered every week (kept retired, as
    // this workout names it in History).
    if (finalizedLog.sessionTemplateId) useProgramStore.getState().releaseEmptyStart(finalizedLog.sessionTemplateId, true);

    const { exercises, programs } = useProgramStore.getState();

    // v1.6 — Personal Records. Detection is local-first and runs regardless of
    // cloud config: a PR is a PR even offline / signed-out. The celebration
    // modal reads lastCelebratedPRs; the cloud push (below) only fires when
    // sync is on, mirroring the workout-session gate.
    const nameOf = (id: string) => exercises.find((e) => e.id === id)?.name ?? 'Exercise';
    const newPRs = detectNewPRs(finalizedLog, get().exercisePRs, nameOf, generateId);
    if (newPRs.length > 0) {
      const exercisePRs = [...newPRs, ...get().exercisePRs];
      storage.setExercisePRs(exercisePRs);
      set(opts?.quiet ? { exercisePRs } : { exercisePRs, lastCelebratedPRs: newPRs });
    }

    // limelog#297 — an older workout finished again (after Undo): the ones
    // done since may hold a record its earlier, wrong figure kept from them.
    if (get().sessionLogs.some((l) => l.finalizedAt && l.loggedAt > finalizedLog.loggedAt)) {
      restorePRs(finalizedLog.sets.map((s) => s.exerciseId));
    }

    // v1.18.1 (LimeLog#75) — stall detection runs here, once per finished
    // workout, for each exercise it has completed sets of. It used to run on
    // every set tick against the workout still in progress.
    const done = new Set(finalizedLog.sets.filter((s) => s.completed).map((s) => s.exerciseId));
    for (const exerciseId of done) get().checkAndFlagStalls(exerciseId);

    const nexus = useNexusStore.getState();
    if (!nexus.configured || !nexus.syncEnabled) return;

    // v1.22 (limelog#127) — from any program, as WorkoutPage does: a workout
    // resumed after its program was switched or archived went up as 'workout'.
    const session = programs.flatMap((p) => p.sessions).find((s) => s.id === finalizedLog.sessionTemplateId);
    const payload = mapSessionLogToNexus(finalizedLog, session, exercises);

    // v1.2 — route through outbox.enqueue instead of pushOrQueue. The
    // outbox handles persistence, single-flight drain, attempt cap, and
    // online/visibility re-triggering. nexusStore.refreshPendingCount reads
    // from the outbox's getStatus, so the Settings card stays accurate. We
    // optimistically stamp `lastPushAt` to the finalize time — the actual
    // network round-trip happens on the outbox drain, which may be moments
    // (online + signed in) or much later (offline / sign-in pending). The
    // UI's "last push" stamp tracks user intent more usefully than the
    // exact server-ack time.
    // v1.20 — the finished workout supersedes any in-progress push still queued.
    outboxCancel('upsert_workout_session', (p) => p.sessionId === logId);
    outboxEnqueue('upsert_workout_session', payload);
    // Push each new PR (push-only, append-only). Derived purely from the sets
    // just pushed — no new user input crosses the boundary.
    for (const pr of newPRs) outboxEnqueue('upsert_exercise_pr', prPayload(pr));
    const store = useNexusStore.getState();
    store.refreshPendingCount();
    store.setLastPushAt(new Date().toISOString());
  },

  // v1.22 (limelog#120) — finished as of when it was started, which is the
  // moment its in-progress push already gave the cloud row (sessionMoment
  // falls back to loggedAt), so the workout keeps its day everywhere. Quiet:
  // a PR found in a week-old workout is stored, not celebrated on app open.
  finishStaleWorkouts: (now = new Date()) => {
    const stale = staleUnfinishedLogs(get().sessionLogs, now);
    for (const l of stale) get().finalizeSession(l.id, { at: l.loggedAt, quiet: true });
    return stale.length;
  },

  unfinalizeSession: (logId) => {
    // v1.20 — reopened here, it is this device's workout from now on: later
    // pulls must not overwrite it (see recoverSessions).
    const sessionLogs = get().sessionLogs.map((l) =>
      l.id === logId
        ? { ...l, finalizedAt: undefined, firstFinishedAt: l.firstFinishedAt ?? l.finalizedAt, origin: undefined }
        : l
    );
    storage.setSessionLogs(sessionLogs);
    set({ sessionLogs });
    retractSessionPRs(logId);
  },

  discardSession: (logId) => {
    cancelLivePush(logId);
    const templateId = get().sessionLogs.find((l) => l.id === logId)?.sessionTemplateId;
    const gone = get().sessionLogs.find((l) => l.id === logId);
    const sessionLogs = get().sessionLogs.filter((l) => l.id !== logId);
    storage.setSessionLogs(sessionLogs);
    set({ sessionLogs });
    // v1.22 (limelog#149): an empty workout's session goes with it.
    if (templateId) useProgramStore.getState().releaseEmptyStart(templateId, sessionLogs.some((l) => l.sessionTemplateId === templateId));
    retractSessionPRs(logId);
    restorePRs(gone?.sets.map((s) => s.exerciseId) ?? []);
    // v1.7 (BUG-6) — tombstone the discard so recovery-hydrate never resurrects
    // this workout from its still-present cloud row (push-only = no cloud
    // delete). Deduped; the list only grows with intentional discards.
    const tombstones = storage.getSessionTombstones();
    if (!tombstones.includes(logId)) {
      storage.setSessionTombstones([...tombstones, logId]);
    }
    // v1.16 (limelog#32) — and tombstone it in the cloud. The local list above
    // only protects THIS device: a workout finished (so pushed), then undone
    // and discarded, stayed live upstream, kept counting in NCC, and came back
    // on any other device's recovery. There is no telling here whether this
    // log ever reached the cloud (Undo clears finalizedAt), so the tombstone
    // is always sent; for a workout that was never pushed it matches no row.
    // v1.22 (limelog#127) — signed in, whatever the sync setting: a workout
    // pushed before sync was turned off stayed live upstream otherwise.
    // limelog#345 — signed in or not: a guest's queued push went up once they
    // signed in and kept their data. v1.20 — signed in, it would only be
    // deleted again.
    outboxCancel('upsert_workout_session', (p) => p.sessionId === logId);
    const nexus = useNexusStore.getState();
    if (nexus.configured && nexus.userId) outboxEnqueue('delete_workout_session', { id: logId });
    nexus.refreshPendingCount();
  },

  // v1.20 (LimeLog#110 item 1) — `incoming` is every live workout upstream.
  // Missing ones are added, as before, and marked as the cloud's. Those, and
  // only those, are then kept current: another device now pushes a workout
  // while it is still in progress, so the copy taken at its first set must
  // follow its later sets and its Finish, and must go when it is discarded
  // there. A workout made on this device is never touched (the push-only
  // model: this device is its authority), nor is one reopened here with Undo.
  //
  // Removal trusts `incoming` to be complete: the pull pages through every row
  // and throws rather than return nothing when it cannot see the account
  // (nexusRecovery.ts), and both callers drop a result from a changed account.
  recoverSessions: (incoming) => {
    const tombstoned = new Set(storage.getSessionTombstones());
    const byId = new Map(incoming.map((l) => [l.id, { ...l, origin: 'cloud' as const }]));
    let changed = 0;
    const kept: SessionLog[] = [];
    // Cloud workouts removed or replaced here: their PR rows go with them.
    const stale = new Set<string>();
    for (const l of get().sessionLogs) {
      const theirs = byId.get(l.id);
      byId.delete(l.id);
      if (l.origin !== 'cloud' || !l.finalizedAt) { kept.push(l); continue; }
      if (!theirs) { changed++; stale.add(l.id); continue; }
      if (sameLog(l, theirs)) kept.push(l);
      else { kept.push(theirs); changed++; stale.add(l.id); }
    }
    const toAdd = [...byId.values()].filter((l) => !tombstoned.has(l.id));
    changed += toAdd.length;
    if (changed === 0) return 0;
    // Recovered sessions slot in by date: newest first, as the history and
    // list views expect.
    const sessionLogs = [...toAdd, ...kept].sort(
      (a, b) => new Date(b.loggedAt).getTime() - new Date(a.loggedAt).getTime(),
    );
    storage.setSessionLogs(sessionLogs);
    set({ sessionLogs });
    // v1.22 (limelog#119) — workouts that came from the cloud get their PRs,
    // so the next workout is measured against the real history. Stored only:
    // not celebrated, and not pushed (the cloud has its own rows for them, and
    // a cloud workout is finished, undone or discarded on the device that made
    // it, which retracts its own rows). A cloud workout removed or changed
    // here drops its local rows, and a changed one is detected again.
    if (toAdd.length > 0 || stale.size > 0) {
      const base = get().exercisePRs.filter((p) => !stale.has(p.sessionId));
      const rebuilt = rebuildPRs(sessionLogs, base, prName, generateId);
      if (rebuilt.length > 0 || base.length !== get().exercisePRs.length) {
        const exercisePRs = [...rebuilt, ...base];
        storage.setExercisePRs(exercisePRs);
        set({ exercisePRs });
      }
    }
    return changed;
  },

  logSet: (logId, s) => {
    const newSet: SetLog = { ...s, id: generateId(), sessionLogId: logId };
    const sessionLogs = get().sessionLogs.map((l) =>
      l.id === logId ? { ...l, sets: [...l.sets, newSet] } : l
    );
    storage.setSessionLogs(sessionLogs);
    set({ sessionLogs });
    scheduleLivePush(logId);
    return newSet;
  },

  updateSet: (logId, setId, updates) => {
    const sessionLogs = get().sessionLogs.map((l) =>
      l.id === logId
        ? { ...l, sets: l.sets.map((s) => (s.id === setId ? { ...s, ...updates } : s)) }
        : l
    );
    storage.setSessionLogs(sessionLogs);
    set({ sessionLogs });
    scheduleLivePush(logId);
  },

  deleteSet: (logId, setId) => {
    const sessionLogs = get().sessionLogs.map((l) =>
      l.id === logId ? { ...l, sets: l.sets.filter((s) => s.id !== setId) } : l
    );
    storage.setSessionLogs(sessionLogs);
    set({ sessionLogs });
    scheduleLivePush(logId);
  },

  swapExercise: (logId, sessionExerciseId, programmedExerciseId, toExerciseId) => {
    const sessionLogs = get().sessionLogs.map((l) => {
      if (l.id !== logId) return l;
      const from = l.exerciseSwaps?.[sessionExerciseId] ?? programmedExerciseId;
      if (from === toExerciseId) return l;
      // A COMPLETED set is a lift that happened and is never moved or dropped;
      // the page only offers a swap before one exists. Unfinished rows for the
      // outgoing exercise are dropped: their weights belong to a different
      // movement, and carrying 100 kg from a squat onto a leg press would be a
      // wrong default rather than a helpful one.
      // limelog#296: another slot's rows for the same exercise stay.
      const sets = l.sets.filter((s) =>
        s.exerciseId !== from || s.completed || (s.slotId != null && s.slotId !== sessionExerciseId));
      const swaps = { ...(l.exerciseSwaps ?? {}) };
      if (toExerciseId === programmedExerciseId) delete swaps[sessionExerciseId];
      else swaps[sessionExerciseId] = toExerciseId;
      return { ...l, sets, exerciseSwaps: Object.keys(swaps).length ? swaps : undefined };
    });
    storage.setSessionLogs(sessionLogs);
    set({ sessionLogs });
  },

  logJump: (j) => {
    const jump: VerticalJumpLog = { ...j, id: generateId() };
    const jumpLogs = [jump, ...get().jumpLogs];
    storage.setJumpLogs(jumpLogs);
    set({ jumpLogs });
  },

  deleteJump: (id) => {
    const jumpLogs = get().jumpLogs.filter((j) => j.id !== id);
    storage.setJumpLogs(jumpLogs);
    set({ jumpLogs });
  },

  checkAndFlagStalls: (exerciseId) => {
    // v1.18.1 (LimeLog#75): finished workouts and completed sets only. This
    // counted the workout in progress, unfinished rows included, so after two
    // flat sessions the first set of a third flagged a plateau, and the flag
    // stayed when the lifter then went on to add weight.
    const counts = (s: SetLog) => s.exerciseId === exerciseId && s.completed && s.weightKg !== null;
    const finished = get().sessionLogs.filter((l) => l.finalizedAt && l.sets.some(counts));
    if (finished.reduce((n, l) => n + l.sets.filter(counts).length, 0) < 9) return;

    const logs = finished
      .sort((a, b) => new Date(b.loggedAt).getTime() - new Date(a.loggedAt).getTime())
      .slice(0, 3);

    if (logs.length < 3) return;

    const topWeights = logs.map((l) => Math.max(...l.sets.filter(counts).map((s) => s.weightKg!)));

    const isPlateaued = topWeights[0] <= topWeights[1] && topWeights[1] <= topWeights[2];
    if (!isPlateaued) return;

    const existing = get().stallFlags.find(
      (f) => f.exerciseId === exerciseId && !f.resolved
    );
    if (existing) return;

    const flagType: StallFlagType = 'weight_plateau';
    const flag: StallFlag = {
      id: generateId(),
      exerciseId,
      detectedAt: new Date().toISOString(),
      sessionLogIds: logs.map((l) => l.id),
      flagType,
      resolved: false,
    };
    const stallFlags = [...get().stallFlags, flag];
    storage.setStallFlags(stallFlags);
    set({ stallFlags });
  },

  resolveFlag: (flagId, action) => {
    const stallFlags = get().stallFlags.map((f) =>
      f.id === flagId ? { ...f, resolved: true, resolutionAction: action } : f
    );
    storage.setStallFlags(stallFlags);
    set({ stallFlags });
  },

  clearCelebratedPRs: () => set({ lastCelebratedPRs: null }),

  currentPRFor: (exerciseId) => currentPR(get().exercisePRs, exerciseId),

  prHistoryFor: (exerciseId) =>
    get()
      .exercisePRs.filter((p) => p.exerciseId === exerciseId)
      .sort((a, b) => a.date.localeCompare(b.date)),

  prsForSession: (sessionId) => get().exercisePRs.filter((p) => p.sessionId === sessionId),

  getSetsForExercise: (exerciseId) =>
    get().sessionLogs.flatMap((l) => l.sets.filter((s) => s.exerciseId === exerciseId)),

  getLastSessionLog: (sessionTemplateId) =>
    get().sessionLogs
      .filter((l) => l.sessionTemplateId === sessionTemplateId)
      .sort((a, b) => new Date(b.loggedAt).getTime() - new Date(a.loggedAt).getTime())[0] ?? null,
}));
