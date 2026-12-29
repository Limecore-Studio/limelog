import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useProgramStore } from '@/store/programStore';
import { useLogStore } from '@/store/logStore';
import { useShallow } from 'zustand/react/shallow';
import { useUserStore } from '@/store/userStore';
import { formatWeight, toDisplayWeight, fromDisplayWeight, formatDayKey } from '@/utils/helpers';
import { playRestComplete } from '@/utils/audio';
import { getLastSessionSets, type LastSessionRef } from '@/lib/lastSessionSets';
import { coachFor, type CoachResult } from '@/lib/coach/forExercise';
import { deloadTemplates } from '@/lib/coach/history';
import { CoachHint } from '@/components/CoachHint';
import { localDateKey } from '@/utils/localDate';
import { ghostCount, ghostWeightKg } from '@/lib/ghostSets';
import { resolveDone } from '@/lib/setCompletion';
import { nextSetNumber, slotHistory, slotSets } from '@/lib/slotSets';
import { finishOffer } from '@/lib/finishProgression';
import { untickedSets } from '@/lib/finishCheck';
import type { SetLog, SessionLog, ExercisePR } from '@/types/logging';
import { WeightUpModal, type QualifyingExercise } from '@/components/WeightUpModal';
import { FatigueRating } from '@/components/FatigueRating';
import { DebriefSection } from '@/components/DebriefSection';
import { useConfirm } from '@/components/confirmContext';
import { PlateBar } from '@/components/PlateBar';
import { PlateKeypad } from '@/components/PlateKeypad';
import { WeightInput } from '@/components/WeightInput';
import { NumberInput } from '@/components/NumberInput';
import { convertLoad, usesBarbell } from '@/utils/plateMath';
import { useThemeStore } from '@/store/themeStore';
import { SwapExerciseSheet } from '@/components/SwapExerciseSheet';
import { AddExerciseSheet } from '@/components/AddExerciseSheet';
import { effectiveExerciseId } from '@/lib/exerciseSwap';
import { ChevronLeft, Plus, Trash2, X, Flag, Play, Timer, ArrowLeftRight, Disc, Trophy } from 'lucide-react';
import { prSetId } from '@/lib/prDetection';
import './WorkoutPage.css';
import { haptic } from '@/lib/haptic';
import { loadActiveRest, saveActiveRest, clearActiveRest, type RestState } from '@/lib/activeRest';
import { exerciseLabel, shownName } from '@/i18n/names';
import { Switch } from '@/components/kit/Form';
import { UndoBar } from '@/components/UndoBar';
import { focusAfterDelete, offerUndo } from '@/components/undo';
import { ltr } from '@/utils/bidi';

const DEFAULT_REST_SECONDS = 90;

// v1.7 (BUG-9) — the rest timer is now WALL-CLOCK based, not a decrementing
// in-memory counter. The old model ran `setInterval` subtracting 1 each tick
// and held the count only in React state — so backgrounding the app (Android
// freezes WebView JS timers) made it drift/appear to "reset," and a process
// kill wiped it entirely, dumping the user out of the workout with no timer.
// Now we persist the ABSOLUTE end time to localStorage and always derive the
// remaining seconds from `Date.now()`. Backgrounding no longer matters (on
// resume we just recompute from wall-clock), and a kill-then-resume rehydrates
// the live timer from storage. The persisted record is scoped to the workout's
// logId so a stale timer never bleeds into a different session.
// v1.22 (limelog#147): the record lives in lib/activeRest.ts, shared with
// the workout pill in Layout.

function remainingSecs(rest: RestState | null, now: number): number {
  return rest ? Math.max(0, Math.ceil((rest.endsAt - now) / 1000)) : 0;
}

/** The weekday's name in the app's language. 2026-11-15 was a Sunday. */
function weekdayName(day: number, lang: string): string {
  return new Date(2026, 10, 15 + day).toLocaleDateString(lang, { weekday: 'long' });
}

/** limelog#355 (LL-13): 150 seconds reads 2:30. */
const restClock = (secs: number) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

export function WorkoutPage() {
  const { t, i18n } = useTranslation();
  const confirm = useConfirm();
  const { logId = '' } = useParams();
  const navigate = useNavigate();
  const { programs, exercises, updateSessionExercise, addSessionExercise } = useProgramStore();
  const { sessionLogs, logSet, updateSet, deleteSet, swapExercise, setPerceivedFatigue, finalizeSession, discardSession, currentPRFor } = useLogStore();
  const { profile } = useUserStore();
  // v1.14 Item 13 — the bay is a Cast Iron idea, so the weight-up modal
  // asks the same question ExerciseSection already asks further down.
  const pageTheme = useThemeStore((s) => s.theme);

  const log = sessionLogs.find((l) => l.id === logId) ?? null;
  // v1.18.1 (LimeLog#74 review): looked up in every program, not just the
  // active one, so a workout Today offers to resume always opens: one started
  // under another program, or in a phase deleted since (deletePhase keeps it).
  const session = useMemo(
    () => programs.flatMap((p) => p.sessions).find((s) => s.id === log?.sessionTemplateId) ?? null,
    [programs, log?.sessionTemplateId]
  );

  // LAST and Coach read the whole history, and this page renders once a second
  // while resting and on every keystroke. So they are worked out from what they
  // depend on: the other workouts, and of this one only which exercise and slot
  // each set is in, never what is typed into it.
  const otherLogs = useLogStore(useShallow((s) => s.sessionLogs.filter((l) => l.id !== logId)));
  const shape = JSON.stringify(log && [
    log.sessionTemplateId, log.exerciseSwaps,
    log.sets.map((s) => [s.exerciseId, s.slotId, s.setNumber]),
  ]);
  const deloads = useMemo(() => deloadTemplates(programs), [programs]);
  const unit = profile.unitPreference;
  const today = localDateKey(new Date());
  const slotInfo = useMemo(() => {
    const out = new Map<string, { lastSession: LastSessionRef | null; coach: CoachResult | null }>();
    const parsed = JSON.parse(shape) as [string, Record<string, string> | null, [string, string | null, number][]] | null;
    if (!parsed || !session) return out;
    const [sessionTemplateId, swaps, slots] = parsed;
    const current = {
      id: logId, sessionTemplateId, exerciseSwaps: swaps ?? undefined,
      sets: slots.map(([exerciseId, slotId, setNumber]) => ({ exerciseId, slotId: slotId ?? undefined, setNumber })),
    } as SessionLog;
    const logs = [...otherLogs, current];
    const ordered = [...session.exercises].sort((a, b) => a.orderIndex - b.orderIndex);
    for (const se of ordered) {
      const exercise = exercises.find((e) => e.id === effectiveExerciseId(current, se));
      if (!exercise) continue;
      // limelog#320: with the exercise planned twice, each slot's own history.
      const history = slotHistory(logs, ordered, se, exercise.id);
      out.set(se.id, {
        lastSession: getLastSessionSets(history, exercise.id, logId),
        // v2 (limelog#256): next time's weight and reps, from finished workouts only.
        // None in a deload phase: a next weight there invites lifting heavy.
        coach: deloads.has(session.id) ? null : coachFor(history, exercise, se, unit, today, deloads),
      });
    }
    return out;
  }, [otherLogs, shape, session, exercises, deloads, unit, today, logId]);

  // limelog#232: "Add to program (every <weekday>)" for a one-off workout.
  const [addToProgram, setAddToProgram] = useState(false);
  const [rest, setRest] = useState<RestState | null>(null);
  // Bumped once a second while a rest is active, purely to re-render the
  // wall-clock-derived countdown. Not the source of truth — `rest.endsAt` is.
  const [, setTick] = useState(0);
  const [modal, setModal] = useState<{ qualifying: QualifyingExercise[] } | null>(null);
  // v1.15 Item 8 — the SessionExercise whose swap sheet is open.
  const [swapSeId, setSwapSeId] = useState<string | null>(null);
  // v1.22 (limelog#149, M part): the Add exercise sheet.
  const [adding, setAdding] = useState(false);

  // v1.22 (limecore#127): Skip / +30 s on the rest notification change the
  // stored rest; adopt it.
  useEffect(() => {
    const reread = () => {
      const saved = loadActiveRest();
      setRest(saved && saved.logId === logId && saved.endsAt > Date.now()
        ? { endsAt: saved.endsAt, total: saved.total, exerciseName: saved.exerciseName }
        : null);
    };
    window.addEventListener('limelog:rest-changed', reread);
    return () => window.removeEventListener('limelog:rest-changed', reread);
  }, [logId]);

  // Rehydrate a still-running rest on mount (covers process-death + resume, and
  // a plain remount). Only adopt it if it belongs to THIS workout and hasn't
  // already elapsed; otherwise clear the stale record.
  useEffect(() => {
    const saved = loadActiveRest();
    if (saved && saved.logId === logId && saved.endsAt > Date.now()) {
      setRest({ endsAt: saved.endsAt, total: saved.total, exerciseName: saved.exerciseName });
    } else if (saved) {
      clearActiveRest();
    }
  }, [logId]);

  // The single interval: while a rest is active, tick once a second to refresh
  // the countdown, and fire completion the moment wall-clock passes endsAt.
  // Re-created whenever `rest` changes (start / adjust / skip), so there's never
  // a dangling timer. Because remaining is derived from Date.now(), a resume
  // after backgrounding is automatically correct — no drift, no reset.
  useEffect(() => {
    if (!rest) return;
    const check = () => {
      if (Date.now() >= rest.endsAt) {
        playRestComplete();
        clearActiveRest();
        setRest(null);
      } else {
        setTick((t) => t + 1);
      }
    };
    const id = setInterval(check, 1000);
    return () => clearInterval(id);
  }, [rest]);

  const startRest = useCallback((secs: number, exerciseName: string) => {
    if (!secs || secs <= 0) return;
    const next: RestState = { endsAt: Date.now() + secs * 1000, total: secs, exerciseName };
    saveActiveRest(next, logId);
    setRest(next);
  }, [logId]);

  const skipRest = useCallback(() => {
    clearActiveRest();
    setRest(null);
  }, []);

  const adjustRest = useCallback((delta: number) => {
    setRest((prev) => {
      if (!prev) return null;
      const nextRemaining = Math.max(1, remainingSecs(prev, Date.now()) + delta);
      const next: RestState = {
        ...prev,
        endsAt: Date.now() + nextRemaining * 1000,
        total: Math.max(prev.total, nextRemaining),
      };
      saveActiveRest(next, logId);
      return next;
    });
  }, [logId]);

  // limelog#298: a finished workout is changed through Undo (on Today), which
  // takes its records and sync along. Back must not open it for editing.
  if (log?.finalizedAt) return <Navigate to="/today" replace />;

  if (!log || !session) {
    return (
      <div className="workout-page workout-page--missing">
        <button className="workout-page__back" onClick={() => navigate('/today')}>
          <ChevronLeft size={18} /> {t('common.back')}
        </button>
        <p className="workout-page__missing-msg">{t('log.missing')}</p>
      </div>
    );
  }

  const orderedExercises = [...session.exercises].sort((a, b) => a.orderIndex - b.orderIndex);
  const completedCount = log.sets.filter((s) => s.completed).length;
  const plannedCount = orderedExercises.reduce((sum, se) => sum + se.targetSets, 0);
  const pct = plannedCount > 0 ? Math.min(100, (completedCount / plannedCount) * 100) : 0;

  // The "current" exercise is the first one that still has incomplete sets — drives the idle rest bar.
  const currentExercise = orderedExercises.find((se) => {
    return slotSets(log, orderedExercises, se).filter((s) => s.completed).length < se.targetSets;
  }) ?? orderedExercises[0];
  const currentExerciseObj = currentExercise
    ? exercises.find((e) => e.id === effectiveExerciseId(log, currentExercise))
    : undefined;
  const idleRestSecs = currentExercise?.restSeconds ?? DEFAULT_REST_SECONDS;
  // v1.18.1 (LimeLog#77) — shown in the rest bar, so it is translated.
  const idleRestLabel = currentExerciseObj ? exerciseLabel(currentExerciseObj.name) : t('workout.workout');

  function computeQualifying(log: SessionLog, sessionLogs: SessionLog[]): QualifyingExercise[] {
    if (!session) return [];
    // limelog#331: a deload phase is lifted lighter on purpose.
    if (deloads.has(session.id)) return [];
    const result: QualifyingExercise[] = [];
    for (const se of session.exercises) {
      const exercise = exercises.find((e) => e.id === se.exerciseId);
      if (!exercise) continue;
      const offer = finishOffer(log, sessionLogs, session.exercises, se, exercise, profile.unitPreference, deloads);
      if (offer) result.push({ se, exercise, ...offer, sessionId: session.id });
    }
    return result;
  }

  // v1.22 (limecore#130): a finished workout is the user's own action, so it
  // gets the success haptic. Not in finalizeSession, which also finishes
  // stale workouts quietly in the background (#120).
  function finishWorkout() {
    finalizeSession(log!.id);
    // limelog#232: opted in at the finish, the one-off becomes a session of
    // the program on its weekday. Off by default.
    if (addToProgram && session?.oneOff && session.exercises.length > 0) {
      const id = session.id;
      void import('@/lib/emptyWorkout').then((m) => m.scheduleOneOff(id));
    }
    haptic.success();
  }

  async function handleFinish() {
    // limelog#390: only ticked sets are synced and counted, so sets typed but
    // not ticked are asked about. Closing the question goes back to the workout.
    const unticked = untickedSets(log!, orderedExercises, (id) => slotInfo.get(id)?.lastSession?.sets);
    if (unticked.length > 0) {
      let leaveOut = false;
      const tick = await confirm({
        title: t('log.untickedTitle'),
        message: t('log.untickedBody', { count: unticked.length }),
        confirmLabel: t('log.untickedTick'),
        altLabel: t('log.untickedLeave'),
        onAlt: () => { leaveOut = true; },
        destructive: false,
      });
      if (!tick && !leaveOut) return;
      if (tick) for (const s of unticked) updateSet(log!.id, s.id, s.updates);
    }
    // Read again: the sets may just have been ticked.
    const logs = useLogStore.getState().sessionLogs;
    const now = logs.find((l) => l.id === log!.id);
    if (!now) return;
    // limelog#389: nothing done is not a workout, so it is not saved as one.
    if (!now.sets.some((s) => s.completed)) {
      const discard = await confirm({
        title: t('log.nothingDoneTitle'),
        message: t('log.nothingDoneBody'),
        confirmLabel: t('log.discardWorkout'),
      });
      if (discard) discardNow();
      return;
    }
    const qualifying = computeQualifying(now, logs);
    if (qualifying.length > 0) {
      setModal({ qualifying });
    } else {
      finishWorkout();
      clearActiveRest();
      navigate('/today');
    }
  }

  function handleModalConfirm(confirmedSeIds: string[]) {
    if (!modal) return;
    for (const item of modal.qualifying) {
      if (confirmedSeIds.includes(item.se.id)) {
        updateSessionExercise(item.sessionId, item.se.id, { targetWeight: item.nextKg });
      }
    }
    finishWorkout();
    clearActiveRest();
    setModal(null);
    navigate('/today');
  }

  function handleModalSkip() {
    finishWorkout();
    clearActiveRest();
    setModal(null);
    navigate('/today');
  }

  async function handleDiscard() {
    // Was a hardcoded English string in a native confirm() — see TodayPage.
    if (!(await confirm({ message: t('log.discardConfirm') }))) return;
    discardNow();
  }

  function discardNow() {
    discardSession(log!.id);
    clearActiveRest();
    navigate('/today');
  }

  function getRestrictionForExercise(exId: string) {
    const exercise = exercises.find((e) => e.id === exId);
    if (!exercise) return null;
    return profile.activeRestrictions.find(
      (r) =>
        r.active &&
        (r.restrictedExerciseIds.includes(exId) ||
          r.restrictedPatterns.includes(exercise.movementPattern))
    ) ?? null;
  }

  const restRemaining = remainingSecs(rest, Date.now());
  const restPct = rest ? (restRemaining / rest.total) * 100 : 0;
  const restUrgent = rest !== null && restRemaining <= 5;

  return (
    <div className="workout-page" style={{ '--workout-progress': `${pct}%` } as React.CSSProperties}>
      <UndoBar bare />
      {/* Sticky top: rest bar OR session header */}
      <div className="workout-top">
        <div className="workout-top__bar">
          <button className="workout-top__back" onClick={() => navigate('/today')} aria-label={t('common.back')}>
            <ChevronLeft size={20} />
          </button>
          <div className="workout-top__title">
            <span className="workout-top__session">{shownName(session)}</span>
            <span className="workout-top__progress-text">
              {t('log.setsProgress', { done: completedCount, total: plannedCount })}
            </span>
          </div>
          <button className="workout-top__discard" onClick={handleDiscard} aria-label={t('log.discardWorkout')}>
            <Trash2 size={16} />
          </button>
        </div>

        {/* Session progress bar */}
        <div className="workout-top__progress" aria-hidden="true">
          <div className="workout-top__progress-fill" style={{ width: `${pct}%` }} />
        </div>

        {/* Persistent rest bar — idle state acts as a one-tap timer launcher */}
        <div className={`rest-bar${rest ? ' rest-bar--active' : ' rest-bar--idle'}${restUrgent ? ' rest-bar--urgent' : ''}`}>
          <div
            className="rest-bar__fill"
            style={{ width: rest ? `${restPct}%` : '0%' }}
            aria-hidden="true"
          />
          <div className="rest-bar__content">
            {rest ? (
              <>
                <div className="rest-bar__label">
                  <span className="rest-bar__label-eyebrow">{t('log.restingEyebrow')}</span>
                  <span className="rest-bar__label-ex">{rest.exerciseName}</span>
                </div>
                <div className="rest-bar__seconds" dir="ltr">
                  <span className="rest-bar__seconds-num">{restClock(restRemaining)}</span>
                </div>
                <div className="rest-bar__actions">
                  <button onClick={() => adjustRest(-15)} aria-label={t('log.subSeconds')}>−15</button>
                  <button onClick={() => adjustRest(15)} aria-label={t('log.addSeconds')}>+15</button>
                  <button className="rest-bar__skip" onClick={skipRest} aria-label={t('log.skipRest')}>
                    <X size={16} />
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="rest-bar__label">
                  <span className="rest-bar__label-eyebrow"><Timer size={11} /> {t('log.restTimer')}</span>
                  <span className="rest-bar__label-ex">{idleRestLabel} · <bdi dir="ltr">{restClock(idleRestSecs)}</bdi></span>
                </div>
                <button
                  className="rest-bar__start"
                  onClick={() => startRest(idleRestSecs, idleRestLabel)}
                  aria-label={t('log.startRestAria', { secs: idleRestSecs })}
                >
                  <Play size={14} />
                  <span>{t('log.startRest')}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="workout-body">
        {orderedExercises.map((se, idx) => {
          const exId = effectiveExerciseId(log, se);
          const exercise = exercises.find((e) => e.id === exId);
          if (!exercise) return null;
          const programmed = exId !== se.exerciseId ? exercises.find((e) => e.id === se.exerciseId) : undefined;
          const restriction = getRestrictionForExercise(exId);
          const isRestrictedAvoid = restriction?.severity === 'avoid';
          const mySets = slotSets(log, orderedExercises, se);
          const doneSets = mySets.filter((s) => s.completed).length;
          const allDone = doneSets >= se.targetSets;
          const { lastSession = null, coach = null } = slotInfo.get(se.id) ?? {};
          const pr = currentPRFor(exercise.id);

          return (
            <ExerciseSection
              key={se.id}
              index={idx + 1}
              exerciseName={exerciseLabel(exercise.name)}
              exerciseId={exercise.id}
              equipment={exercise.equipment}
              lastSession={lastSession}
              coach={coach}
              pr={pr}
              // v1.22 (limelog#148): the set that beats the record, badged now.
              prSet={prSetId(mySets, pr)}
              targetSetsCount={se.targetSets}
              targetReps={se.targetReps}
              targetRpe={se.targetRpe}
              // The programmed weight is for the programmed lift, and would be
              // a wrong placeholder and plate bay for its substitute.
              targetWeight={programmed ? undefined : se.targetWeight}
              restSeconds={se.restSeconds}
              swappedFrom={programmed && exerciseLabel(programmed.name)}
              // Offered until the first set is done, then withdrawn: a finished
              // set is a lift that happened and a swap must not orphan it.
              onSwap={doneSets === 0 ? () => setSwapSeId(se.id) : undefined}
              restriction={restriction}
              isRestrictedAvoid={isRestrictedAvoid}
              sets={mySets}
              doneSets={doneSets}
              allDone={allDone}
              unit={profile.unitPreference}
              onLogSet={(newSet) =>
                logSet(log.id, {
                  ...newSet, exerciseId: exercise.id, slotId: se.id,
                  setNumber: nextSetNumber(log.sets, exercise.id),
                })
              }
              onUpdateSet={(setId, updates) => updateSet(log.id, setId, updates)}
              // limelog#355 (LL-2): at once, with a way back.
              onDeleteSet={(setId) => {
                const at = log.sets.findIndex((s) => s.id === setId);
                const gone = log.sets[at];
                const n = mySets.findIndex((s) => s.id === setId) + 1;
                deleteSet(log.id, setId);
                offerUndo('undo.set', { n }, () => useLogStore.getState().restoreSet(log.id, gone, at));
              }}
              onCompleteSet={(setId, completed, restSecs) => {
                updateSet(log.id, setId, { completed });
                // v1.22 (limecore#130): confirms the tick (and the rest it starts).
                if (completed) haptic.light();
                // v1.18.1 (LimeLog#75): no stall check here any more. It ran on
                // every tick against the workout still in progress, so the first
                // set of a session flagged a plateau the rest of it then broke.
                // finalizeSession runs it once, on completed sets.
                if (completed) startRest(restSecs ?? DEFAULT_REST_SECONDS, exerciseLabel(exercise.name));
              }}
            />
          );
        })}

        {/* v1.22 (limelog#149, M part): an empty workout starts with no
            exercises; any workout can take one more. It joins this session,
            so the next one has it planned. */}
        {orderedExercises.length === 0 && <p className="workout-empty-hint">{t('log.emptyWorkoutHint')}</p>}
        <button type="button" className="workout-add-exercise" onClick={() => setAdding(true)}>
          <Plus size={14} aria-hidden="true" />
          <span>{t('log.addExercise')}</span>
        </button>
        {adding && (
          <AddExerciseSheet
            exercises={exercises}
            onClose={() => setAdding(false)}
            onPick={(exerciseId) => {
              addSessionExercise(session.id, {
                exerciseId,
                orderIndex: orderedExercises.length,
                targetSets: 3,
                targetReps: '8-10',
              });
              setAdding(false);
            }}
          />
        )}

        <div className="workout-finalize">
          <FatigueRating
            value={log.perceivedFatigue}
            onChange={(v) => setPerceivedFatigue(log.id, v)}
          />

          {/* Opt-in only. FatigueRating above stays as the always-available
              way to record how the session went. */}
          {profile.aiEnabled && <DebriefSection logId={log.id} />}

          {session?.oneOff && session.exercises.length > 0 && (
            <Switch
              label={t('log.addToProgram', { day: weekdayName(session.dayOfWeek, i18n.language) })}
              helper={t('log.addToProgramHelp', { day: weekdayName(session.dayOfWeek, i18n.language) })}
              checked={addToProgram}
              onChange={setAddToProgram}
            />
          )}

          <button className="workout-finish-btn" onClick={handleFinish}>
            <Flag size={16} />
            <span>{t('log.finishWorkout')}</span>
          </button>
        </div>
      </div>

      {(() => {
        const se = swapSeId ? orderedExercises.find((x) => x.id === swapSeId) : undefined;
        const current = se ? exercises.find((e) => e.id === effectiveExerciseId(log, se)) : undefined;
        if (!se || !current) return null;
        const programmed = current.id !== se.exerciseId ? exercises.find((e) => e.id === se.exerciseId) ?? null : null;
        return (
          <SwapExerciseSheet
            current={current}
            programmed={programmed}
            exercises={exercises.filter((e) => !e.archived)}
            restrictions={profile.activeRestrictions}
            onClose={() => setSwapSeId(null)}
            onPick={(toId) => {
              swapExercise(log.id, se.id, se.exerciseId, toId);
              setSwapSeId(null);
            }}
          />
        );
      })()}

      {modal && (
        <WeightUpModal
          qualifying={modal.qualifying}
          unit={profile.unitPreference}
          showBay={pageTheme === 'cast-iron'}
          onConfirm={handleModalConfirm}
          onSkip={handleModalSkip}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}

interface ExerciseSectionProps {
  index: number;
  exerciseName: string;
  exerciseId: string;
  equipment?: string;
  lastSession?: LastSessionRef | null;
  coach?: CoachResult | null;
  pr?: ExercisePR | null;
  /** v1.22 (limelog#148) — the set Finish will record as a new PR. */
  prSet: string | null;
  targetSetsCount: number;
  targetReps: string;
  targetRpe?: number;
  targetWeight?: number;
  restSeconds?: number;
  /** v1.15 Item 8 — name of the programmed exercise this one replaces. */
  swappedFrom?: string;
  /** Absent once a set is done, which hides the swap control. */
  onSwap?: () => void;
  restriction: { severity: string; label: string } | null;
  isRestrictedAvoid: boolean;
  sets: SetLog[];
  doneSets: number;
  allDone: boolean;
  unit: 'kg' | 'lb';
  onLogSet: (set: Omit<SetLog, 'id' | 'sessionLogId' | 'exerciseId' | 'setNumber'>) => SetLog;
  onUpdateSet: (setId: string, updates: Partial<SetLog>) => void;
  onDeleteSet: (setId: string) => void;
  onCompleteSet: (setId: string, completed: boolean, restSecs: number | undefined) => void;
}

function ExerciseSection({
  index,
  exerciseName,
  equipment,
  lastSession,
  coach,
  pr,
  prSet,
  targetSetsCount,
  targetReps,
  targetRpe,
  targetWeight,
  restSeconds,
  swappedFrom,
  onSwap,
  restriction,
  isRestrictedAvoid,
  sets,
  doneSets,
  allDone,
  unit,
  onLogSet,
  onUpdateSet,
  onDeleteSet,
  onCompleteSet,
}: ExerciseSectionProps) {
  const { t } = useTranslation();
  const [override, setOverride] = useState(false);
  const restricted = isRestrictedAvoid && !override;

  // ── The plate bay ────────────────────────────────────────────────────
  //
  // Cast Iron ONLY, and that is not a licensing decision — it is the theme's
  // regression gate. With `[data-theme]` unset the app has to render exactly
  // as it did before this theme existed, and a bar drawn across every
  // exercise header is not "exactly as it did".
  //
  // The weight shown is the one you are about to lift: the first set still
  // open, falling back to the programmed target. A bay showing the last
  // completed set would be a picture of work already done.
  // Two conditions the first cut of this missed, both from the v1.13 review.
  //
  // `usesBarbell` existed in plateMath and was never called, so the bay drew
  // an Olympic bar for cable and dumbbell work — a picture of equipment that
  // is not in the room.
  //
  // `convertLoad` existed and was never called either: the weight went
  // through `toDisplayWeight`, which rounds to one decimal for display. 100 kg
  // became 220.5 lb, no combination of plates makes a half pound, and every
  // ordinary set grew a spurious "+0.25 UNMADE" tape chip. `convertLoad`
  // snaps to the nearest load the plates can actually build, which is the
  // whole point of drawing them.
  const castIron = useThemeStore((s) => s.theme) === 'cast-iron';
  const nextSet = sets.find((s) => !s.completed);
  // limelog#284: the weight a row offers is what its ✓ logs, whether it is
  // still a ghost or already a set.
  const offeredKg = (i: number) => ghostWeightKg(i, targetWeight, lastSession?.sets);
  // The next set is a row of its own only once touched; until then it is the
  // first ghost row (v1.22), which the bay and the keypad did not know (2.0.1).
  const ghosts = restricted ? 0 : ghostCount(targetSetsCount, sets.length);
  const firstGhostWeight = offeredKg(sets.length);
  const nextWeightKg = (nextSet
    ? nextSet.weightKg ?? offeredKg(sets.indexOf(nextSet))
    : ghosts > 0 ? firstGhostWeight : targetWeight) ?? null;
  const showBay =
    castIron && !restricted && usesBarbell(equipment) && nextWeightKg != null && nextWeightKg > 0;
  // v1.14 Item 13 — the bay becomes the way in. It already shows the weight of
  // the set you are about to lift, so tapping it edits THAT set: one thing on
  // screen, one thing it changes. Nothing to open when there is no open set.
  const [keypadOpen, setKeypadOpen] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const hasNext = !!nextSet || ghosts > 0;
  const canStack = showBay && hasNext;
  // limelog#41 (owner, option C): the keypad is an input method, so it is
  // free in every theme. It gets its own button, "Load the bar", beside Add
  // set, for any barbell exercise with an open set, including one with no
  // weight yet (the bay needs a weight to draw). The drawing itself stays Cast
  // Iron: in other themes the keypad shows the total as a number instead.
  const canLoad = !restricted && usesBarbell(equipment) && hasNext;

  // limelog#42 (B2): DONE on an empty field logs the target shown in it; with
  // no target to take, DONE is refused and the reps field is flagged instead.
  const [repsNeeded, setRepsNeeded] = useState<string | null>(null);
  function tapDone(s: SetLog, i: number) {
    if (s.completed) {
      onCompleteSet(s.id, false, restSeconds);
      return;
    }
    const r = resolveDone(s, targetReps, offeredKg(i));
    if (!r.ok) {
      setRepsNeeded(s.id);
      document.getElementById(`reps-${s.id}`)?.focus();
      return;
    }
    if (Object.keys(r.fill).length > 0) onUpdateSet(s.id, r.fill);
    setRepsNeeded(null);
    onCompleteSet(s.id, true, restSeconds);
  }

  // v1.22 (limelog#151) — the planned sets not logged yet, as ghost rows. Only
  // the first is live (sets are done in order); touching it creates the set.
  function ghostEdit(fields: Partial<Pick<SetLog, 'weightKg' | 'reps' | 'rpe'>>) {
    onLogSet({ weightKg: null, reps: null, rpe: null, completed: false, ...fields });
  }
  function tapGhostDone() {
    const r = resolveDone({ reps: null, weightKg: null }, targetReps, firstGhostWeight);
    if (!r.ok) {
      setRepsNeeded('ghost');
      document.getElementById('reps-ghost')?.focus();
      return;
    }
    const created = onLogSet({ weightKg: r.fill.weightKg ?? null, reps: r.fill.reps ?? null, rpe: null, completed: false });
    setRepsNeeded(null);
    onCompleteSet(created.id, true, restSeconds);
  }

  function addSet() {
    const last = sets[sets.length - 1];
    onLogSet({
      weightKg: last?.weightKg ?? targetWeight ?? null,
      reps: last?.reps ?? null,
      rpe: last?.rpe ?? null,
      completed: false,
    });
  }

  return (
    <section ref={sectionRef} className={`ex-section${allDone ? ' ex-section--done' : ''}`}>
      <header className="ex-section__head">
        <div className="ex-section__index">{String(index).padStart(2, '0')}</div>
        <div className="ex-section__head-text">
          <h2 className="ex-section__name">{exerciseName}</h2>
          <div className="ex-section__meta">
            <span><bdi dir="ltr"><strong>{targetSetsCount}</strong>×{targetReps}</bdi></span>
            {targetRpe !== undefined && <span>{t('log.colRpe')} {targetRpe}</span>}
            {targetWeight !== undefined && <span>{formatWeight(targetWeight, unit)}</span>}
            {restSeconds !== undefined && <span>{t('log.restSeconds', { secs: restSeconds })}</span>}
            {pr && (
              <span className="ex-section__pr" title={t('log.currentPr')}>
                {t('log.prBadge')} {ltr(`${formatWeight(pr.weightKg, unit)}×${pr.reps}`)}
              </span>
            )}
          </div>
        </div>
        <div className="ex-section__counter">
          <span className="ex-section__counter-done">{doneSets}</span>
          <span className="ex-section__counter-sep">/</span>
          <span className="ex-section__counter-target">{targetSetsCount}</span>
        </div>
      </header>

      {(swappedFrom || onSwap) && (
        <div className="ex-section__swap-row">
          {swappedFrom && <span className="ex-section__swapped">{t('log.swappedFrom', { name: swappedFrom })}</span>}
          {onSwap && (
            <button type="button" className="ex-section__swap" onClick={onSwap} aria-label={t('log.swapAria', { name: exerciseName })}>
              <ArrowLeftRight size={12} aria-hidden="true" />
              <span>{t('log.swap')}</span>
            </button>
          )}
        </div>
      )}

      {restriction && (
        <div className={`ex-section__flag${restriction.severity === 'avoid' ? ' ex-section__flag--avoid' : ' ex-section__flag--warn'}`}>
          <span>{t(restriction.severity === 'avoid' ? 'log.restrictionAvoid' : 'log.restrictionModify', { label: restriction.label })}</span>
          {restriction.severity === 'avoid' && !override && (
            <button onClick={() => setOverride(true)}>{t('log.override')}</button>
          )}
        </div>
      )}

      {showBay && (
        <PlateBar
          total={convertLoad(nextWeightKg as number, 'kg', unit)}
          unit={unit}
          size="md"
          interactive={canStack}
          onPress={canStack ? () => setKeypadOpen(true) : undefined}
        />
      )}

      {keypadOpen && hasNext && (
        <PlateKeypad
          initial={nextWeightKg != null && nextWeightKg > 0 ? convertLoad(nextWeightKg, 'kg', unit) : null}
          unit={unit}
          drawBar={castIron}
          onClose={() => setKeypadOpen(false)}
          // The keypad works in the DISPLAYED unit and the set stores kg, so
          // the answer is converted back on the way in. v1.18.1 (LimeLog#71):
          // exactly, the same way the weight field converts. It used to snap
          // to KILO plates (`convertLoad(total, unit, 'kg')`), so 225 lb of
          // pound plates was stored as 102.5 kg and read back as 226 lb. The
          // total is already a load the user's own plates build.
          onDone={(total) => {
            const weightKg = fromDisplayWeight(total, unit);
            if (nextSet) onUpdateSet(nextSet.id, { weightKg });
            else ghostEdit({ weightKg });
            setKeypadOpen(false);
          }}
        />
      )}

      {!restricted && (
        <div className="ex-section__sets">
          {/* v1.6 — progressive overload reference: what you did last time. */}
          {lastSession ? (
            <div className="ex-section__last">
              <span className="ex-section__last-label">{t('log.lastSession', { date: formatDayKey(lastSession.date.slice(0, 10), 'unlessThisOne') })}</span>
              <div className="ex-section__last-sets">
                {lastSession.sets.map((s) => (
                  <span key={s.id} dir="ltr" className="ex-section__last-set">
                    {s.weightKg != null ? formatWeight(s.weightKg, unit) : '—'}
                    <span className="ex-section__last-x">×</span>
                    {s.reps ?? '—'}
                  </span>
                ))}
              </div>
            </div>
          ) : (
            <div className="ex-section__last ex-section__last--empty">{t('log.noHistoryYet')}</div>
          )}
          {coach && <CoachHint coach={coach} unit={unit} />}

          <div className="ex-section__set-grid ex-section__set-grid--head">
            <span>{t('log.colDone')}</span>
            <span>{unit}</span>
            <span>{t('log.colReps2')}</span>
            <span>{t('log.colRpe')}</span>
            <span />
          </div>

          {/* v1.22 (limelog#151): keyed by position, so a ghost row that becomes
              a set keeps its inputs (and the focus, mid-typing). limelog#289:
              that holds only while set and ghost rows are ONE list; React does
              not match keys across two. */}
          {[...sets.map((s, i) => (
            <div
              key={`row-${i}`}
              className={`ex-section__set-grid ex-section__set-row${s.completed ? ' ex-section__set-row--done' : ''}${s.id === prSet ? ' ex-section__set-row--pr' : ''}`}
            >
              <button
                className="ex-section__set-check"
                onClick={() => tapDone(s, i)}
                aria-pressed={s.completed}
                aria-label={t('log.setDone', { n: i + 1 }) + (s.id === prSet ? `, ${t('workout.personalRecord')}` : '')}
              >
                {s.completed ? '✓' : i + 1}
                {s.id === prSet && (
                  <span className="ex-section__pr-badge" title={t('workout.personalRecord')}>
                    <Trophy size={9} aria-hidden="true" />
                    {t('log.prBadge')}
                  </span>
                )}
              </button>
              <WeightInput
                weightKg={s.weightKg}
                unit={unit}
                ariaLabel={t('log.setWeightAria', { n: i + 1, unit })}
                placeholder={offeredKg(i) !== undefined ? String(toDisplayWeight(offeredKg(i)!, unit)) : '—'}
                onChange={(weightKg) => onUpdateSet(s.id, { weightKg })}
              />
              <NumberInput
                whole step={1}
                id={`reps-${s.id}`}
                aria-invalid={repsNeeded === s.id || undefined}
                aria-label={t('log.setRepsAria', { n: i + 1 })}
                value={s.reps} placeholder={targetReps}
                onValue={(reps) => {
                  if (repsNeeded === s.id) setRepsNeeded(null);
                  onUpdateSet(s.id, { reps });
                }}
              />
              <NumberInput
                min={6} max={10} step={0.5}
                aria-label={t('log.setRpeAria', { n: i + 1 })}
                value={s.rpe} placeholder={targetRpe !== undefined ? String(targetRpe) : '—'}
                onValue={(rpe) => onUpdateSet(s.id, { rpe })}
              />
              <button
                className="ex-section__set-del"
                onClick={() => {
                  onDeleteSet(s.id);
                  focusAfterDelete(sectionRef.current, '.ex-section__set-check', i, '.ex-section__add');
                }}
                aria-label={t('log.deleteSetN', { n: i + 1 })}
              >
                <Trash2 size={13} />
              </button>
            </div>
          )),
          ...Array.from({ length: ghosts }, (_, g) => {
            const n = sets.length + g + 1;
            const live = g === 0;
            const w = live ? firstGhostWeight : offeredKg(n - 1);
            return (
              <div
                key={`row-${n - 1}`}
                className={`ex-section__set-grid ex-section__set-row ex-section__set-row--ghost${live ? '' : ' ex-section__set-row--later'}`}
              >
                <button
                  className="ex-section__set-check"
                  onClick={tapGhostDone}
                  disabled={!live}
                  aria-pressed={false}
                  aria-label={t('log.setDone', { n })}
                >
                  {n}
                </button>
                <WeightInput
                  weightKg={null}
                  unit={unit}
                  ariaLabel={t('log.setWeightAria', { n, unit })}
                  disabled={!live}
                  placeholder={w !== undefined ? String(toDisplayWeight(w, unit)) : '—'}
                  onChange={(weightKg) => weightKg != null && ghostEdit({ weightKg })}
                />
                <NumberInput
                  whole step={1}
                  id={live ? 'reps-ghost' : undefined}
                  aria-invalid={(live && repsNeeded === 'ghost') || undefined}
                  aria-label={t('log.setRepsAria', { n })}
                  disabled={!live}
                  value="" placeholder={targetReps}
                  onValue={(reps) => {
                    if (reps === null) return;
                    setRepsNeeded(null);
                    ghostEdit({ reps });
                  }}
                />
                <NumberInput
                  min={6} max={10} step={0.5}
                  aria-label={t('log.setRpeAria', { n })}
                  disabled={!live}
                  value="" placeholder={targetRpe !== undefined ? String(targetRpe) : '—'}
                  onValue={(rpe) => rpe !== null && ghostEdit({ rpe })}
                />
                {/* Same shape as a set row, so the row keeps its DOM when it
                    becomes one; nothing to delete yet. */}
                <button className="ex-section__set-del ex-section__set-del--ghost" disabled aria-hidden="true" tabIndex={-1}>
                  <Trash2 size={13} />
                </button>
              </div>
            );
          })]}

          <div className="ex-section__actions">
            <button className="ex-section__add" onClick={addSet}>
              <Plus size={14} />
              <span>{t('log.addSet')}</span>
            </button>
            {canLoad && (
              <button type="button" className="ex-section__add" onClick={() => setKeypadOpen(true)}>
                <Disc size={14} aria-hidden="true" />
                <span>{t('log.plateKeypad')}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
