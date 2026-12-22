// v2 Coach (limelog#256): the Coach tab on Progress. A weekly sets-per-muscle
// heatmap against a target range, and the lifts that have stalled, each with
// its deload. Reads the logs only: nothing here edits a set or a plan.

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Card } from '@/components/ui';
import { useLogStore } from '@/store/logStore';
import { useProgramStore } from '@/store/programStore';
import { useUserStore } from '@/store/userStore';
import { exerciseLabel } from '@/i18n/names';
import { muscleLabel } from '@/i18n/nameSearch';
import { exerciseSessions, deloadTemplates } from '@/lib/coach/history';
import { localDateKey } from '@/utils/localDate';
import { detectPlateau } from '@/lib/coach/plateau';
import { parseRepRange } from '@/lib/coach/progression';
import { phaseSessions, resolvePhase } from '@/lib/todaySessions';
import { GROUP_LABEL, MUSCLE_GROUPS, TARGET_RANGE, lastWeeks, volumeStatus, weeklyVolume } from '@/lib/coach/volume';
import { formatLocale, formatNumber } from '@/utils/numberFormat';
import { plateauReason, targetLine } from './coachText';
import './CoachPanel.css';

const WEEKS = 6;

function weekLabel(mondayKey: string): string {
  const [y, m, d] = mondayKey.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(formatLocale(), { day: 'numeric', month: 'numeric' });
}

export function CoachPanel() {
  const { t } = useTranslation();
  const sessionLogs = useLogStore((s) => s.sessionLogs);
  const exercises = useProgramStore((s) => s.exercises);
  const programs = useProgramStore((s) => s.programs);
  const unit = useUserStore((s) => s.profile.unitPreference);

  const weeks = useMemo(() => lastWeeks(new Date(), WEEKS), []);
  const volume = useMemo(() => weeklyVolume(sessionLogs, exercises, weeks), [sessionLogs, exercises, weeks]);
  const hasAny = MUSCLE_GROUPS.some((g) => volume[g].some((v) => v > 0));

  const stalled = useMemo(() => {
    const deloads = deloadTemplates(programs);
    const active = programs.find((p) => p.status === 'active');
    const planned = phaseSessions(active, resolvePhase(active).current?.id).flatMap((s) => s.exercises);
    const out: Array<{ id: string; name: string; plateau: NonNullable<ReturnType<typeof detectPlateau>> }> = [];
    for (const e of exercises) {
      // The planned sets and range, as the workout hint has them: without
      // them the two give different deload set counts.
      const slot = planned.find((se) => se.exerciseId === e.id);
      const plateau = detectPlateau(exerciseSessions(sessionLogs, e.id, deloads), {
        equipment: e.equipment, unit, today: localDateKey(new Date()),
        plannedSets: slot?.targetSets, range: parseRepRange(slot?.targetReps),
      });
      if (plateau) out.push({ id: e.id, name: exerciseLabel(e.name), plateau });
    }
    return out.sort((a, b) => b.plateau.sessions - a.plateau.sessions);
  }, [sessionLogs, programs, exercises, unit]);

  return (
    <div className="coach-panel">
      <Card padding="md">
        <h3 className="coach-panel__title">{t('coach.volumeTitle')}</h3>
        <p className="coach-panel__sub">{t('coach.volumeSub')}</p>
        {!hasAny ? (
          <p className="coach-panel__empty">{t('coach.volumeEmpty')}</p>
        ) : (
          <>
            <div className="coach-heat" role="table" aria-label={t('coach.volumeTitle')}>
              <div className="coach-heat__row coach-heat__row--head" role="row">
                <span role="columnheader" />
                {weeks.map((w, i) => (
                  <span key={w} role="columnheader" className={`coach-heat__week${i === WEEKS - 1 ? ' is-now' : ''}`}>
                    {i === WEEKS - 1 ? t('coach.thisWeek') : weekLabel(w)}
                  </span>
                ))}
              </div>
              {MUSCLE_GROUPS.map((g) => {
                const range = TARGET_RANGE[g];
                return (
                  <div key={g} className="coach-heat__row" role="row">
                    <span role="rowheader" className="coach-heat__muscle">
                      {muscleLabel(GROUP_LABEL[g])}
                      <span className="coach-heat__range">{range.min}–{range.max}</span>
                    </span>
                    {volume[g].map((sets, i) => {
                      const status = volumeStatus(sets, range);
                      return (
                        <span
                          key={weeks[i]}
                          role="cell"
                          className={`coach-heat__cell coach-heat__cell--${status}${i === WEEKS - 1 ? ' is-now' : ''}`}
                          aria-label={t('coach.cellAria', { muscle: muscleLabel(GROUP_LABEL[g]), sets: formatNumber(sets, 1), min: range.min, max: range.max, status: t(`coach.status.${status}`) })}
                        >
                          {sets > 0 ? formatNumber(sets, Number.isInteger(sets) ? 0 : 1) : ''}
                        </span>
                      );
                    })}
                  </div>
                );
              })}
            </div>
            <ul className="coach-legend">
              {(['low', 'in', 'high'] as const).map((s) => (
                <li key={s}>
                  <span className={`coach-heat__cell coach-heat__cell--${s} coach-legend__swatch`} aria-hidden="true" />
                  {t(`coach.status.${s}`)}
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      <Card padding="md">
        <h3 className="coach-panel__title">{t('coach.stalledTitle')}</h3>
        {stalled.length === 0 ? (
          <p className="coach-panel__empty">{t('coach.stalledNone')}</p>
        ) : (
          <ul className="coach-stalled">
            {stalled.map(({ id, name, plateau }) => (
              <li key={id} className="coach-stalled__item">
                <span className="coach-stalled__name">{name}</span>
                <span className="coach-stalled__deload">
                  {t('coach.deloadLabel')} {targetLine(plateau.deload.weightKg, plateau.deload.reps, plateau.deload.sets, unit)}
                </span>
                <span className="coach-stalled__why">{plateauReason(t, plateau)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <p className="coach-panel__note">{t('coach.note')}</p>
    </div>
  );
}
