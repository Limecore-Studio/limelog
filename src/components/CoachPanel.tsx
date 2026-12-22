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
import { localDateKey } from '@/utils/localDate';
import { stalledLifts } from '@/lib/coach/stalled';
import { GROUP_LABEL, MUSCLE_GROUPS, TARGET_RANGE, lastWeeks, volumeStatus, weeklyVolume } from '@/lib/coach/volume';
import { formatLocale, formatNumber } from '@/utils/numberFormat';
import { plateauReason, targetLine } from './coachText';
import './CoachPanel.css';

const WEEKS = 6;

/** A map wider than the card opens on this week, at its end. */
function toThisWeek(map: HTMLDivElement | null) {
  if (map) map.scrollLeft = (document.documentElement.dir === 'rtl' ? -1 : 1) * map.scrollWidth;
}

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

  const stalled = useMemo(
    () => stalledLifts(sessionLogs, exercises, programs, unit, localDateKey(new Date()))
      .map(({ exercise, plateau }) => ({ id: exercise.id, name: exerciseLabel(exercise.name), plateau })),
    [sessionLogs, programs, exercises, unit],
  );

  return (
    <div className="coach-panel">
      <Card padding="md">
        <h3 className="coach-panel__title">{t('coach.volumeTitle')}</h3>
        <p className="coach-panel__sub">{t('coach.volumeSub')}</p>
        {!hasAny ? (
          <p className="coach-panel__empty">{t('coach.volumeEmpty')}</p>
        ) : (
          <>
            <div ref={toThisWeek} className="coach-heat" role="table" aria-label={t('coach.volumeTitle')}>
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
                          {/* limelog#355 (LL-13): a word, so colour is not the only sign. */}
                          {status !== 'none' && <span className="coach-heat__state">{t(`coach.statusShort.${status}`)}</span>}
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
                  <span className={`coach-heat__cell coach-heat__cell--${s} coach-legend__swatch`} aria-hidden="true">
                    <span className="coach-heat__state">{t(`coach.statusShort.${s}`)}</span>
                  </span>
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
