// v2 (limelog#257) — readiness from last night's sleep and the resting heart
// rate, on the Body page. Rules and maths: lib/readiness.ts. Read-only and
// local-only, like steps; hidden where Health Connect is not available.
// A guide only: it does not touch the plan or any logged set.

import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Card, Button } from '@/components/ui';
import { healthCapability } from '@/utils/healthConnect';
import { hasRecoveryPermission, readRecovery, requestRecoveryPermission, type RecoveryData } from '@/utils/healthRecovery';
import { SLEEP_TARGET_MIN } from '@/lib/readiness';
import { weekdayNames } from '@/utils/helpers';
import { formatNumber } from '@/utils/numberFormat';
import './HealthConnect.css';

type Status = 'loading' | 'unavailable' | 'needsPermission' | 'ready';

export function ReadinessCard() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<Status>('loading');
  const [data, setData] = useState<RecoveryData | null>(null);

  const load = useCallback(async () => {
    const cap = await healthCapability();
    if (!cap.available) return setStatus('unavailable');
    if (!(await hasRecoveryPermission())) return setStatus('needsPermission');
    setData(await readRecovery());
    setStatus('ready');
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const hm = (min: number) => {
    const r = Math.round(min);
    return t('health.readiness.hm', { h: Math.floor(r / 60), m: r % 60 });
  };

  if (status === 'loading' || status === 'unavailable') return null;

  if (status === 'needsPermission') {
    return (
      <Card padding="md" className="hc-card">
        <div className="hc-card__header">
          <h3 className="hc-card__title">{t('health.readiness.title')}</h3>
        </div>
        <p className="hc-card__empty">{t('health.readiness.connectBody')}</p>
        <Button variant="primary" fullWidth onClick={() => void requestRecoveryPermission().then((ok) => { if (ok) void load(); })}>
          {t('health.readiness.connect')}
        </Button>
      </Card>
    );
  }

  const r = data?.today ?? null;
  const week = data ? data.sleepMin.slice(-7) : [];
  const weekDays = data ? data.days.slice(-7) : [];
  const narrow = weekdayNames('narrow');
  const maxMin = Math.max(SLEEP_TARGET_MIN, ...week.map((m) => m ?? 0));
  // limelog#279: the sentence is picked from the rounded figures it prints.
  const short = r?.sleepMin != null && Math.round(r.sleepMin) < SLEEP_TARGET_MIN;
  const hrDelta = r && r.rhr != null && r.rhrBaseline != null ? Math.round(r.rhr - r.rhrBaseline) : null;

  return (
    <Card padding="md" className="hc-card">
      <div className="hc-card__header">
        <h3 className="hc-card__title">{t('health.readiness.title')}</h3>
        <span className="hc-card__source">{t('health.viaHealthConnect')}</span>
      </div>
      {r ? (
        <>
          <p className={`hc-readiness hc-readiness--${r.level}`}>
            <span className="hc-readiness__level">{t(`health.readiness.level.${r.level}`)}</span>
            <span className="hc-readiness__score">{t('health.readiness.score', { score: r.score })}</span>
          </p>
          <ul className="hc-readiness__reasons">
            {r.sleepMin != null && (
              <li>
                {short
                  ? t('health.readiness.sleepShort', { duration: hm(r.sleepMin), target: hm(SLEEP_TARGET_MIN) })
                  : t('health.readiness.sleepOk', { duration: hm(r.sleepMin) })}
              </li>
            )}
            {r.rhr != null && (
              <li>
                {hrDelta == null
                  ? t('health.readiness.hrNoBase', { bpm: formatNumber(r.rhr, 0) })
                  : hrDelta > 0
                    ? t('health.readiness.hrUp', { bpm: formatNumber(r.rhr, 0), delta: formatNumber(hrDelta, 0) })
                    : t('health.readiness.hrOk', { bpm: formatNumber(r.rhr, 0) })}
              </li>
            )}
          </ul>
        </>
      ) : (
        <p className="hc-card__empty">{t('health.readiness.noSleep')}</p>
      )}
      {week.some((m) => m != null) && (
        <div className="hc-bars" role="img" aria-label={t('health.readiness.sleepWeek')}>
          {week.map((m, i) => (
            <div key={weekDays[i]} className="hc-bars__col">
              <div className="hc-bars__track">
                {/* limelog#355 (LL-13): no data is no bar, not a very short night. */}
                {m != null && <div className="hc-bars__fill" style={{ height: `${(m / maxMin) * 100}%` }} />}
              </div>
              <span className="hc-bars__label">{narrow[new Date(`${weekDays[i]}T12:00:00`).getDay()]}</span>
            </div>
          ))}
        </div>
      )}
      <p className="hc-card__note">{t('health.readiness.note')}</p>
    </Card>
  );
}
