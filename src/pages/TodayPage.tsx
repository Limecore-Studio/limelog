import { lazy, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useProgramStore } from '@/store/programStore';
import { useLogStore } from '@/store/logStore';
import { useUserStore } from '@/store/userStore';
import type { SessionTemplate } from '@/types/program';
import { getDayOfWeek, formatWeight, formatDate } from '@/utils/helpers';
import { sessionsForDay, resolvePhase, deloadTargetReps, todaysLog, resumableLogs, recentlyFinished, activeWorkoutId } from '@/lib/todaySessions';
import { bestEstimateForExercise, missedRepRatio } from '@/utils/oneRepMax';
import { openStalls } from '@/utils/stall';
import { useToday } from '@/utils/useToday';
import { EmptyState, Button, Badge } from '@/components/ui';
import { Dumbbell, AlertTriangle, CheckCircle2, TrendingUp, ChevronRight, Footprints } from 'lucide-react';
import { useConfirm } from '@/components/confirmContext';
import './TodayPage.css';
import { OptionalChunk } from '@/components/OptionalChunk';
import { exerciseLabel, shownName } from '@/i18n/names';
import { PageHeader } from '@/components/kit/PageHeader';

// v1.18.1 (LimeLog#70) — out of the startup chunk. The cardio form opens only
// on a tap. The Health Connect strip renders nothing until its async
// capability and permission checks finish, so loading it after first paint
// changes nothing on screen; its code is shared with the Body page's card.
// Each sits in its own Suspense with no fallback: suspending to Layout's
// boundary would blank the whole page while the chunk loads.
const CardioLogModal = lazy(() => import('@/components/CardioLogModal').then((m) => ({ default: m.CardioLogModal })));
const UndoBar = lazy(() => import('@/components/UndoBar').then((m) => ({ default: m.UndoBar })));
const HealthTodayStrip = lazy(() => import('@/components/HealthConnect').then((m) => ({ default: m.HealthTodayStrip })));

export function TodayPage() {
  const { t, i18n } = useTranslation();
  const confirm = useConfirm();
  const navigate = useNavigate();
  // v1.9 (Item 4) — cardio logging. Reachable from both branches of this page:
  // someone who only runs has no program, so gating it behind the program view
  // would hide it from exactly the person it exists for.
  const [showCardio, setShowCardio] = useState(false);
  // For `Activity added`: mounted with the form, so it is there to be announced.
  const [cardioOpened, setCardioOpened] = useState(false);
  if (showCardio && !cardioOpened) setCardioOpened(true);
  const savedBar = cardioOpened && <OptionalChunk><UndoBar /></OptionalChunk>;
  const [starting, setStarting] = useState(false);
  // v1.22 (limelog#149, M part): log a lift without building a program first.
  const startEmpty = () => {
    void import('@/lib/emptyWorkout')
      .then((m) => navigate(`/workout/${m.startEmptyWorkout(t)}`))
      .catch((e) => console.error('[empty workout] could not start it:', e));
  };
  const { programs, activeProgram, exercises, advancePhase } = useProgramStore();
  const { sessionLogs, startSession, unfinalizeSession, discardSession, stallFlags, finishStaleWorkouts } = useLogStore();
  const unit = useUserStore((s) => s.profile.unitPreference);
  const stallCount = useUserStore((s) => s.profile.deloadThresholds.stallCountTrigger);
  // v1.22 (limelog#120) — a workout with sets done that has aged out of the
  // resume cards below is finished, so it reaches History like it reached
  // the cloud. Today is the app's landing page, so this runs on each visit.
  useEffect(() => {
    finishStaleWorkouts();
  }, [finishStaleWorkouts]);

  // v1.22 (limecore#127) — the "Log today's workout" launcher shortcut
  // (open/today?start=1): the workout already open, else today's first session
  // not done yet, started; with nothing for today it stays here, where the
  // empty state offers a program or an empty workout.
  const [params, setParams] = useSearchParams();
  const wantsStart = params.get('start') === '1';
  useEffect(() => {
    if (!wantsStart) return;
    setParams({}, { replace: true });
    const state = useLogStore.getState();
    const open = activeWorkoutId(state.sessionLogs, Date.now());
    if (open) {
      navigate(`/workout/${open}`);
      return;
    }
    const at = new Date();
    for (const s of todaySessions) {
      const existing = todaysLog(state.sessionLogs, s.id, at);
      if (existing?.finalizedAt) continue;
      const log = existing ?? (activeProgram ? state.startSession(s.id, activeProgram.id) : null);
      if (log) navigate(`/workout/${log.id}`);
      return;
    }
    // todaySessions and activeProgram are read once, at the moment of the tap.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsStart]);

  // Coming back to an app left open overnight shows today, not yesterday.
  useToday();
  const now = new Date();
  const today = getDayOfWeek();
  const dayName = t(`today.dayFull.${(['sun','mon','tue','wed','thu','fri','sat'] as const)[today]}`);
  const dateStr = now.toLocaleDateString(i18n.language || 'en', { day: 'numeric', month: 'long' });

  // v1.2 — phase tracking honors Program.activePhaseId when set. Old
  // programs without the field fall back to lowest-orderIndex (matches
  // v1.1 behavior). v1.18.1 (LimeLog#73): resolved by the same function
  // advancePhase uses, so "Next phase" always has somewhere to go.
  const { current: phase, next: nextPhase } = resolvePhase(activeProgram);

  // limelog#43 - the active phase's sessions for today, not every phase's.
  const todaySessions: SessionTemplate[] = sessionsForDay(activeProgram, today, phase?.id);

  // v1.18.1 (LimeLog#74) — any unfinished workout the cards below do not show,
  // whatever day it was started, so one begun before midnight stays reachable.
  const resumeCards = resumableLogs(sessionLogs, todaySessions, now).map((l) => (
    <div key={l.id} className="today-session">
      <div className="today-session__header">
        <div className="today-session__title-block">
          <span className="today-session__name">
            {programs.flatMap((p) => p.sessions).find((s) => s.id === l.sessionTemplateId)?.name ?? l.sessionName ?? t('progress.unknownSession')}
          </span>
          <span className="today-session__sub">{t('today.startedOn', { date: formatDate(l.loggedAt) })}</span>
        </div>
        <div className="today-session__active-actions">
          <Button variant="primary" size="md" onClick={() => handleResume(l.id)}>
            {t('today.resumeWorkout')}
          </Button>
          <button className="today-session__discard" onClick={() => handleDiscard(l.id)} aria-label={t('today.discard')}>
            {t('today.discard')}
          </button>
        </div>
      </div>
    </div>
  ));

  // limelog#319 — Undo for a workout finished today that has no card below.
  // Not one whose program was deleted: undone, it could not be opened (#334).
  const planned = programs.flatMap((p) => p.sessions);
  const undoable = recentlyFinished(sessionLogs, todaySessions, now)
    .filter((l) => planned.some((s) => s.id === l.sessionTemplateId));
  const doneCards = undoable.map((l) => (
    <div key={l.id} className="today-session">
      <div className="today-session__header">
        <div className="today-session__title-block">
          <span className="today-session__name">
            {planned.find((s) => s.id === l.sessionTemplateId)!.name}
          </span>
          <span className="today-session__sub">{t('today.startedOn', { date: formatDate(l.loggedAt) })}</span>
        </div>
        <div className="today-session__done-row">
          <Badge label={t('today.done')} variant="success" />
          <button className="today-session__undo" onClick={() => unfinalizeSession(l.id)}>
            {t('today.undo')}
          </button>
        </div>
      </div>
    </div>
  ));

  // v1.2 — deload suggestion. Walks the last 3 finalized sessions and
  // compares logged reps to each exercise's targetReps lower-bound.
  // ≥30% missed-rep ratio surfaces a soft "consider deload" banner.
  // Does not auto-advance — the user always decides.
  const deloadSuggestion = useMemo(() => {
    if (!activeProgram) return null;
    if (phase?.type === 'deload') return null; // already on a deload phase
    // v1.18.1 (LimeLog#73): each workout is judged against its own session's
    // targets, not whichever phase listed the exercise first.
    const targetReps = deloadTargetReps(activeProgram, phase?.id);
    const recent = [...sessionLogs]
      .filter((l) => l.finalizedAt && !l.activityType) // a run has no reps to miss
      .sort((a, b) => new Date(b.finalizedAt!).getTime() - new Date(a.finalizedAt!).getTime());
    const result = missedRepRatio(recent, targetReps, 3);
    // Need a meaningful sample size — single-set ratios overreact.
    if (result.totalSets < 10) return null;
    if (result.ratio < 0.3) return null;
    return result;
  }, [activeProgram, sessionLogs, phase?.type, phase?.id]);

  function handleAdvancePhase() {
    if (!activeProgram || !nextPhase) return;
    const advanced = advancePhase(activeProgram.id);
    if (advanced) {
      // No flash component here — the Badge update at the top of the
      // page provides instant visual confirmation that the advance
      // landed (phase name + variant change).
    }
  }

  function handleStartSession(session: SessionTemplate) {
    const log = startSession(session.id, activeProgram!.id);
    navigate(`/workout/${log.id}`);
  }

  function handleResume(logId: string) {
    navigate(`/workout/${logId}`);
  }

  async function handleDiscard(logId: string) {
    // Was a hardcoded English string in a native confirm() — the message stayed
    // English in all ten languages, and the buttons came from the OS locale.
    if (!(await confirm({ message: t('log.discardConfirm') }))) return;
    discardSession(logId);
  }

  const activeStalls = openStalls(stallFlags, sessionLogs, stallCount);

  if (!activeProgram) {
    return (
      <>
      <PageHeader title={dayName} date={dateStr} />
      <div className="today-page">
        {resumeCards}
        {doneCards}
        {programs.length === 0 ? (
          // v1.22 (limelog#149, owner decision): no program at all, which is
          // the first launch. A ready full-body program, or build your own as
          // before. The program is built on demand (data/starterProgram.ts).
          <EmptyState
            icon={<Dumbbell size={36} />}
            title={t('today.starterTitle')}
            description={t('today.starterBody')}
            action={
              <div className="today-starter__actions">
                <Button
                  variant="primary"
                  disabled={starting}
                  onClick={() => {
                    setStarting(true);
                    void import('@/data/starterProgram')
                      .then((m) => m.createStarterProgram(t))
                      .catch((e) => console.error('[starter] could not create it:', e))
                      .finally(() => setStarting(false));
                  }}
                >
                  {t('today.starterUse')}
                </Button>
                <Button variant="ghost" onClick={() => navigate('/program')}>{t('today.starterOwn')}</Button>
                <Button variant="ghost" onClick={startEmpty}>{t('today.emptyWorkout')}</Button>
              </div>
            }
          />
        ) : (
          <EmptyState
            icon={<Dumbbell size={36} />}
            title={t('today.noProgramTitle')}
            description={t('today.noProgramBody')}
            action={
              <div className="today-starter__actions">
                <Button variant="primary" onClick={() => navigate('/program')}>{t('today.goToPrograms')}</Button>
                <Button variant="ghost" onClick={startEmpty}>{t('today.emptyWorkout')}</Button>
              </div>
            }
          />
        )}
        {/* A program is for lifting. Cardio needs none, so it stays reachable
            here — this is the screen a runner who never builds a program sees
            every time they open the app. */}
        <Button variant="ghost" fullWidth onClick={() => setShowCardio(true)}>
          <Footprints size={16} /> {t('cardio.logButton')}
        </Button>
        {showCardio && (
          <OptionalChunk onFail={() => setShowCardio(false)}>
            <CardioLogModal onClose={() => setShowCardio(false)} />
          </OptionalChunk>
        )}
        {savedBar}
      </div>
      </>
    );
  }

  return (
    <>
    <PageHeader title={dayName} date={dateStr} />
    <div className="today-page">
      {/* v1.24 polish (E3): the phase tag sits in the steps strip, at its
          end. The row wraps instead of clipping a long phase name, and with
          no Health Connect (web, F-Droid) the tag stands on its own. */}
      <div className="today-strip">
        <OptionalChunk>
          <HealthTodayStrip />
        </OptionalChunk>
        {phase && (
          <Badge
            label={shownName(phase)}
            variant={
              phase.type === 'deload' ? 'info'
              : phase.type === 'peaking' ? 'accent'
              : phase.type === 'intensification' ? 'warning'
              : 'muted'
            }
            size="md"
          />
        )}
      </div>

      {resumeCards}
      {doneCards}

      {/* v1.9 (Item 4) — a run or ride belongs to no program, so it sits
          outside the session list rather than inside it. */}
      <div className="today-cardio-row">
        <Button variant="ghost" size="sm" onClick={() => setShowCardio(true)}>
          <Footprints size={15} /> {t('cardio.logButton')}
        </Button>
      </div>
      {showCardio && (
        <OptionalChunk onFail={() => setShowCardio(false)}>
          <CardioLogModal onClose={() => setShowCardio(false)} />
        </OptionalChunk>
      )}
      {savedBar}

      {activeStalls.length > 0 && (
        <div className="today-alert">
          <AlertTriangle size={15} />
          {/* Was English-only, and pluralised with `length > 1 ? 's' : ''` —
              which is wrong even in English for 0, and meaningless in the nine
              other languages. i18next resolves the CLDR category instead. */}
          <span>{t('today.stallAlert', { count: activeStalls.length })}</span>
        </div>
      )}

      {/* v1.2 — deload suggestion from missed-rep heuristic. Only shows
          when ≥30% of completed sets in the last 3 sessions fell short
          of their target rep lower-bound, AND we're not already on a
          deload phase. Suggestion only — never auto-advances. */}
      {deloadSuggestion && (
        <div className="today-alert today-alert--warn">
          <AlertTriangle size={15} />
          {/* Two whole sentences rather than a shared stem plus a fragment:
              composing copy from pieces forces every translator into English
              word order. */}
          <span>
            {t(nextPhase ? 'today.deloadAdvance' : 'today.deloadSchedule', {
              missed: deloadSuggestion.missedSets,
              total: deloadSuggestion.totalSets,
            })}
          </span>
        </div>
      )}

      {/* v1.2 — phase advance prompt. Shown whenever there's a next
          phase available; the user manually triggers progression. The
          deload heuristic above can prompt this.
          v1.4 — variant + size aligned with Start session (primary md)
          since both are "begin the next thing" actions and should share
          the same visual weight. The chevron stays as a direction cue. */}
      {nextPhase && (
        <div className="today-phase-advance">
          <div className="today-phase-advance__copy">
            <span className="today-phase-advance__label">{t('today.nextPhase')}</span>
            <span className="today-phase-advance__name">{shownName(nextPhase)}</span>
          </div>
          <Button variant="primary" size="md" onClick={handleAdvancePhase}>
            {t('today.advance')} <ChevronRight size={14} aria-hidden="true" />
          </Button>
        </div>
      )}

      {todaySessions.length === 0 ? (
        <EmptyState
          icon={<CheckCircle2 size={36} />}
          title={t('today.restTitle')}
          description={t('today.restBody')}
          // limelog#232: a rest day (or a program with no sessions yet) still
          // offers a lift. It is a one-off: the week stays as it is.
          action={<Button variant="ghost" onClick={startEmpty}>{t('today.emptyWorkout')}</Button>}
        />
      ) : (
        todaySessions.map((session) => {
          // Only today's logs count as "active for today" — last week's data stays in the past.
          const log = todaysLog(sessionLogs, session.id, now);
          const isDone = log !== undefined && log.finalizedAt !== undefined;
          const isActive = log !== undefined && !isDone;

          const completedCount = log?.sets.filter((s) => s.completed).length ?? 0;
          const plannedCount = session.exercises.reduce((sum, se) => sum + se.targetSets, 0);

          // v1.2 — top estimated 1RM for the session's first exercise
          // (usually the main lift). Surfaces in the card header as
          // motivation/context. Omitted if no prior data exists.
          const firstEx = session.exercises[0];
          const firstExName = firstEx ? exercises.find((e) => e.id === firstEx.exerciseId)?.name : null;
          const firstExBest = firstEx ? bestEstimateForExercise(sessionLogs, firstEx.exerciseId) : null;

          return (
            <div key={session.id} className="today-session">
              <div className="today-session__header">
                <div className="today-session__title-block">
                  <span className="today-session__name">{shownName(session)}</span>
                  <span className="today-session__sub">
                    {t('today.exercises', { count: session.exercises.length, sets: plannedCount })}
                  </span>
                  {firstExBest != null && firstExName && (
                    <span className="today-session__orm" title={t('today.e1rmTitle')}>
                      <TrendingUp size={11} aria-hidden="true" />
                      {' '}{t('today.topE1rm')} · {exerciseLabel(firstExName)}: {formatWeight(firstExBest, unit)}
                    </span>
                  )}
                </div>
                {!log && (
                  <Button variant="primary" size="md" onClick={() => handleStartSession(session)}>
                    {t('today.start')}
                  </Button>
                )}
                {isActive && (
                  <div className="today-session__active-actions">
                    <Button variant="primary" size="md" onClick={() => handleResume(log!.id)}>
                      {t('today.resume')}
                    </Button>
                    <button
                      className="today-session__discard"
                      onClick={() => handleDiscard(log!.id)}
                      aria-label={t('today.discard')}
                    >
                      {t('today.discard')}
                    </button>
                  </div>
                )}
                {isDone && (
                  <div className="today-session__done-row">
                    <Badge label={t('today.done')} variant="success" />
                    <button
                      className="today-session__undo"
                      onClick={() => unfinalizeSession(log!.id)}
                    >
                      {t('today.undo')}
                    </button>
                  </div>
                )}
              </div>

              {isActive && (
                <div className="today-session__progress-row">
                  <div className="today-session__progress">
                    <div
                      className="today-session__progress-fill"
                      style={{ width: `${plannedCount > 0 ? Math.min(100, (completedCount / plannedCount) * 100) : 0}%` }}
                    />
                  </div>
                  <span className="today-session__progress-text">
                    {completedCount} / {plannedCount}
                  </span>
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
    </>
  );
}
