// ── v1.3 BodyMetricsPage (BUG-19) ─────────────────────────────────────────
//
// Body metrics promoted from a ProgressPage tab to a first-class page + nav
// tab. NCC no longer mirrors body metrics (v1.3 scope reduction), so LimeLog
// is the sole owner and the feature earns a dedicated surface.
//
// v1.4 — the top of the page is now BodyMetricsSummaryCard: NCC's old
// body-metrics widget (weight hero + trend pill + sparkline w/ 7-day MA +
// measurements grid + all-time journey sub-line), rebuilt in LimeLog's
// lime/brutalist style, brought home since NCC dropped its body card in the
// scope reduction. The summary card owns the weight chart, so the panel below
// renders with showTrend={false} to avoid a duplicate chart; the panel keeps
// recent entries and progress photos. v1.24 polish (E4): the log form is
// BodyEntryForm, opened by "+ Log" in the header.

import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
import { BodyMetricsPanel } from '@/components/BodyMetricsPanel';
import { BodyMetricsSummaryCard } from '@/components/BodyMetricsSummaryCard';
import { HealthWeekCard } from '@/components/HealthConnect';
import { ReadinessCard } from '@/components/ReadinessCard';
import './BodyMetricsPage.css';
import { PageHeader } from '@/components/kit/PageHeader';
import { BodyEntryForm } from '@/components/BodyEntryForm';

export function BodyMetricsPage() {
  const { t } = useTranslation();
  // v1.24 polish (E4): "+ Log" opens the entry form. `true` = a new entry for
  // today; a date = that day's entry (tapped in Recent entries).
  const [entry, setEntry] = useState<string | true | null>(null);
  // v1.22 (limecore#127) — the "Add body measurement" launcher shortcut
  // (open/body?add=1) opens the form, weight field focused.
  const [params, setParams] = useSearchParams();
  const wantsAdd = params.get('add') === '1';
  useEffect(() => {
    if (!wantsAdd) return;
    setParams({}, { replace: true });
    setEntry(true);
  }, [wantsAdd, setParams]);

  return (
    <>
    <PageHeader
      title={t('body.title')}
      primary={{ label: t('body.log'), icon: <Plus size={18} aria-hidden="true" />, onClick: () => setEntry(true) }}
    />
    <div className="body-page">
      <p className="body-page__subtitle">{t('body.subtitle')}</p>

      {/* v1.4 — current weight + trend + measurements, NCC-style card. */}
      <BodyMetricsSummaryCard />

      {/* v1.3 BUG-20 — Health Connect activity (today's steps/calories +
          7-day step bars). Self-gates; hidden when HC is unavailable. */}
      <HealthWeekCard />

      {/* v2 (limelog#257) — readiness from sleep and resting heart rate. */}
      <ReadinessCard />

      <BodyMetricsPanel showTrend={false} onEdit={(d) => setEntry(d)} />
    </div>
    {entry !== null && (
      <BodyEntryForm date={entry === true ? undefined : entry} onClose={() => setEntry(null)} />
    )}
    </>
  );
}
