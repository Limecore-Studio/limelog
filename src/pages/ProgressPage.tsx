import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useProgramStore } from '@/store/programStore';
import { useLogStore } from '@/store/logStore';
import { useUserStore } from '@/store/userStore';
import { useBodyMetricsStore } from '@/store/bodyMetricsStore';
import { formatDate, toDisplayWeight, formatDuration, formatDistance } from '@/utils/helpers';
import { EmptyState, Card, Button, Tabs, TabPanel } from '@/components/ui';
import { JumpLogModal } from '@/components/JumpLogModal';
import { LoadChart } from '@/components/LoadChart';
import { OneRMChart } from '@/components/OneRMChart';
import { PRHistory } from '@/components/PRHistory';
import { CoachPanel } from '@/components/CoachPanel';
import { bestEstimateForExercise } from '@/utils/oneRepMax';
import { openStalls } from '@/utils/stall';
import { strengthToBodyweight } from '@/lib/bodyMetricsAnalysis';
import { sessionMoment } from '@/lib/sessionMoment';
import { BarChart2, TrendingUp, Zap } from 'lucide-react';
import { formatNumber } from '@/utils/numberFormat';
import type { JumpCondition, SessionLog } from '@/types/logging';
import './ProgressPage.css';
import { exerciseLabel, shownName } from '@/i18n/names';
import { PageHeader } from '@/components/kit/PageHeader';
import { PickerField } from '@/components/kit/PickerField';
import { EmptyState as KitEmptyState } from '@/components/kit/Rows';
import { UndoBar } from '@/components/UndoBar';
import { ltr } from '@/utils/bidi';

// LimeLog#196: the stored condition is an identifier ('post_session'), not a
// label. Same keys as the log form (JumpLogModal).
const JUMP_CONDITION_KEY: Record<JumpCondition, string> = {
  fresh: 'jump.condFresh',
  morning: 'jump.condMorning',
  post_session: 'jump.condPost',
};

// v1.3 — the Body tab was promoted to its own /body page (BUG-19); ProgressPage
// keeps the training-analytics tabs only.
type ProgressTab = 'coach' | 'load' | 'orm' | 'jump' | 'history';

export function ProgressPage() {
  const { t } = useTranslation();
  const { programs, exercises } = useProgramStore();
  const { sessionLogs, jumpLogs, stallFlags, getSetsForExercise } = useLogStore();
  const { profile } = useUserStore();
  // v1.2 — latest bodyweight for the strength-to-bodyweight ratio shown on
  // the 1RM leaderboard. Selector reads the latest entry that has weight set.
  const latestBodyweightKg = useBodyMetricsStore((s) => s.latestWeight());
  // v1.24 polish (limelog#231): Library's "View history" opens with that
  // exercise selected (?exercise=<id>).
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const asked = params.get('exercise');
  const [selectedExId, setSelectedExId] = useState<string>(
    asked && exercises.some((e) => e.id === asked) ? asked : (exercises[0]?.id ?? ''),
  );
  const [showJumpModal, setShowJumpModal] = useState(false);
  // v2 (limelog#256): Coach is the first tab and the one that opens, unless a
  // link asked for one exercise's history (?exercise=), which is on Load.
  const [activeTab, setActiveTab] = useState<ProgressTab>(asked ? 'load' : 'coach');

  const unit = profile.unitPreference;
  const activeStalls = openStalls(stallFlags, sessionLogs, profile.deloadThresholds.stallCountTrigger);

  const exercisedLogged = exercises.filter((e) => getSetsForExercise(e.id).length > 0);
  // v1.24 polish (E5): a searchable picker field instead of a native select.
  // The shown exercise is always one with logged sets (the first, unless one
  // was picked or asked for), so the field never reads blank.
  const shownExId = exercisedLogged.some((e) => e.id === selectedExId) ? selectedExId : (exercisedLogged[0]?.id ?? '');
  const shownEx = exercisedLogged.find((e) => e.id === shownExId);
  const exerciseOptions = exercisedLogged.map((e) => ({ value: e.id, label: exerciseLabel(e.name) }));
  const needMore = (count: number) => (
    <KitEmptyState
      icon={<BarChart2 size={28} aria-hidden="true" />}
      text={t('progress.needTwoWith', { count, name: shownEx ? exerciseLabel(shownEx.name) : '' })}
      actionLabel={t('progress.goToToday')}
      onAction={() => navigate('/today')}
    />
  );

  const recentJumps = [...jumpLogs]
    .sort((a, b) => new Date(b.loggedAt).getTime() - new Date(a.loggedAt).getTime())
    .slice(0, 10);

  // v1.19 (LL#103): ordered and dated by when each session happened, so a
  // back-dated activity sits on its own day rather than on the day it was saved.
  const finalizedLogs = [...sessionLogs]
    .filter((l) => l.finalizedAt !== undefined)
    .sort((a, b) => new Date(sessionMoment(b)).getTime() - new Date(sessionMoment(a)).getTime());

  function getSessionName({ sessionTemplateId, sessionName }: SessionLog): string {
    for (const prog of programs) {
      const session = prog.sessions.find((s) => s.id === sessionTemplateId);
      if (session) return shownName(session);
    }
    return sessionName || t('progress.unknownSession');
  }

  return (
    <>
    <PageHeader title={t('progress.title')} />
    <div className="progress-page">

      <Tabs
        tabs={[
          { key: 'coach', label: t('coach.tab') },
          { key: 'load', label: t('progress.tabLoad') },
          { key: 'orm', label: t('progress.tabOrm') },
          { key: 'jump', label: t('progress.tabJump') },
          { key: 'history', label: t('progress.tabHistory') },
        ]}
        activeKey={activeTab}
        onChange={(k) => setActiveTab(k as ProgressTab)}
      />

      <TabPanel tabKey="coach" activeKey={activeTab}>
        <CoachPanel />
      </TabPanel>

      <TabPanel tabKey="load" activeKey={activeTab}>
        <>
          {activeStalls.length > 0 && (
            <div className="progress-stalls">
              <span className="progress-stalls__label">{t('progress.stallFlags')}</span>
              {activeStalls.map((f) => {
                const ex = exercises.find((e) => e.id === f.exerciseId);
                return (
                  <div key={f.id} className="progress-stall-item">
                    {/* Was English-only in a box that is otherwise translated —
                        found while fixing this box's spacing. */}
                    <span>{ex ? exerciseLabel(ex.name) : t('progress.unknownExercise')}</span>
                    <span className="progress-stall-item__type">
                      {f.flagType === 'weight_plateau'
                        ? t('progress.stallWeightPlateau')
                        : t('progress.stallRpeCreep')}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {exercisedLogged.length === 0 ? (
            <EmptyState icon={<BarChart2 size={36} />} title={t('progress.noLoadTitle')} description={t('progress.noLoadBody')} />
          ) : (
            <>
              <PickerField
                label={t('progress.exercise')}
                sheetTitle={t('progress.selectExercise')}
                value={shownExId}
                options={exerciseOptions}
                onChange={setSelectedExId}
              />
              {shownExId && <LoadChart exerciseId={shownExId} sessionLogs={sessionLogs} unit={unit} empty={needMore} />}
            </>
          )}
        </>
      </TabPanel>

      <TabPanel tabKey="orm" activeKey={activeTab}>
        <>
          {/* Estimated 1RM = Brzycki for reps ≤ 10, Epley for 11-12, null
              above 12 reps (formula reliability craters). Per-exercise
              dropdown reuses the same logged-exercise list as the load
              tab so empty exercises don't clutter. Below the chart, a
              ranked list of every exercise's best e1RM gives an at-a-
              glance leaderboard across the user's main lifts. */}
          {exercisedLogged.length === 0 ? (
            <EmptyState
              icon={<TrendingUp size={36} />}
              title={t('progress.noOrmTitle')}
              description={t('progress.noOrmBody')}
            />
          ) : (
            <>
              <PickerField
                label={t('progress.exercise')}
                sheetTitle={t('progress.selectExerciseOrm')}
                value={shownExId}
                options={exerciseOptions}
                onChange={setSelectedExId}
              />
              {shownExId && (
                <OneRMChart exerciseId={shownExId} sessionLogs={sessionLogs} unit={unit} empty={needMore} />
              )}

              {/* Best-ever leaderboard — sorted by estimated 1RM descending.
                  Useful for at-a-glance "where am I strongest" view without
                  cycling the dropdown across every lift. */}
              <div className="progress-orm-list">
                <div className="progress-orm-list__header">{t('progress.bestEstimates')}</div>
                {exercisedLogged
                  .map((e) => ({ ex: e, best: bestEstimateForExercise(sessionLogs, e.id) }))
                  .filter((row) => row.best != null)
                  .sort((a, b) => (b.best ?? 0) - (a.best ?? 0))
                  .slice(0, 10)
                  .map((row) => {
                    const display = toDisplayWeight(row.best ?? 0, unit);
                    // v1.2 — strength-to-bodyweight ratio (best 1RM / latest
                    // logged weight). Only rendered when the user has weight
                    // entries; staying quiet for weight-only-1RM users.
                    const ratio = strengthToBodyweight(row.best, latestBodyweightKg);
                    return (
                      <div key={row.ex.id} className="progress-orm-row">
                        <span className="progress-orm-row__name">{exerciseLabel(row.ex.name)}</span>
                        <span className="progress-orm-row__value">
                          {ltr(`${formatNumber(display)} ${unit}`)}
                          {ratio != null && (
                            <span
                              className="progress-orm-row__ratio"
                              title={t('progress.strengthRatio')}
                            >
                              {' '}· {t('progress.bwRatio', { ratio: formatNumber(ratio, 2, true) })}
                            </span>
                          )}
                        </span>
                      </div>
                    );
                  })}
              </div>

              {/* v1.7 — deferred-from-v1.6 PR history. Per-exercise estimated
                  1RM progression sparkline + tap-through to the full PR list.
                  Renders nothing until the first PR is detected. */}
              <PRHistory unit={unit} />
            </>
          )}
        </>
      </TabPanel>

      <TabPanel tabKey="jump" activeKey={activeTab}>
        <>
          <div className="progress-jump-header">
            <span className="progress-jump-header__count">{t('progress.jumpEntries', { count: jumpLogs.length })}</span>
            <Button size="sm" variant="primary" onClick={() => setShowJumpModal(true)}>
              <Zap size={13} aria-hidden="true" /> {t('progress.logJump')}
            </Button>
          </div>

          {recentJumps.length === 0 ? (
            <EmptyState icon={<Zap size={36} />} title={t('progress.noJumpsTitle')} description={t('progress.noJumpsBody')} action={<Button variant="primary" onClick={() => setShowJumpModal(true)}>{t('progress.logFirstJump')}</Button>} />
          ) : (
            recentJumps.map((j) => (
              <Card key={j.id} padding="sm">
                <div className="jump-entry">
                  <div>
                    <span className="jump-entry__height">{formatNumber(j.heightCm)} cm</span>
                    <span className="jump-entry__condition">{t(JUMP_CONDITION_KEY[j.condition])}</span>
                  </div>
                  <span className="jump-entry__date">{formatDate(j.loggedAt)}</span>
                </div>
                {j.notes && <p className="jump-entry__notes">{j.notes}</p>}
              </Card>
            ))
          )}
        </>
      </TabPanel>

      {showJumpModal && <JumpLogModal onClose={() => setShowJumpModal(false)} />}
      <UndoBar />

      <TabPanel tabKey="history" activeKey={activeTab}>
        <>
          {finalizedLogs.length === 0 ? (
            <EmptyState icon={<BarChart2 size={36} />} title={t('progress.noHistoryTitle')} description={t('progress.noHistoryBody')} />
          ) : (
            finalizedLogs.map((l) => {
              const totalSets = l.sets.filter((s) => s.completed).length;
              // v1.9 (Item 4) — a cardio entry has no session template and no
              // sets, so it names and measures itself differently. `sets`
              // would read "0 sets" for a 10 km run, which is worse than
              // saying nothing.
              const isCardio = !!l.activityType;
              return (
                <Card key={l.id} padding="sm">
                  <div className="history-entry">
                    <div className="history-entry__main">
                      <span className="history-entry__name">
                        {isCardio
                          ? t(`cardio.activity.${l.activityType}`, { defaultValue: l.activityType })
                          : getSessionName(l)}
                      </span>
                      <span className="history-entry__date">{formatDate(sessionMoment(l))}</span>
                    </div>
                    <div className="history-entry__meta">
                      {isCardio ? (
                        <>
                          {l.durationSeconds !== undefined && (
                            <span className="history-entry__sets">{formatDuration(l.durationSeconds)}</span>
                          )}
                          {l.distanceMeters !== undefined && (
                            <span className="history-entry__sets">{formatDistance(l.distanceMeters, unit)}</span>
                          )}
                        </>
                      ) : (
                        <span className="history-entry__sets">{t('progress.setsCount', { count: totalSets })}</span>
                      )}
                      {l.perceivedFatigue !== null && (
                        <span className="history-entry__fatigue">{t('log.colRpe')} {l.perceivedFatigue}</span>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })
          )}
        </>
      </TabPanel>
    </div>
    </>
  );
}
