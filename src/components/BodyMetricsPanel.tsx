// ── v1.2 BodyMetricsPanel ─────────────────────────────────────────────────
//
// All-in-one panel rendered inside ProgressPage's "Body" tab. Three regions:
//   1. Log card — weight (always shown) + opt-in measurements + notes.
//      "Today" button pre-fills today's date; date input lets the user
//      back-fill or correct an older entry.
//   2. Trend chart — last-90-days weight series with a 7-day MA overlay,
//      plus a delta pill ("−1.2 kg over 30d").
//   3. Photos — date-keyed local-only progress photos with capture button.
//
// v1.24 polish (E4): the log form and its "Fields to track" chips moved to
// BodyEntryForm, a full-screen form opened by "+ Log" in the page header.
// Tapping a recent entry opens it there.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatNumber } from '@/utils/numberFormat';
import { formatDayKey } from '@/utils/helpers';
import { Card } from '@/components/ui';
import { Camera, Download, Trash2 } from 'lucide-react';
import { useConfirm } from '@/components/confirmContext';
import { useBodyMetricsStore } from '@/store/bodyMetricsStore';
import { useUnitSystem } from '@/store/unitSystem';
import {
  formatLength,
  formatWeight,
  kgToLb,
} from '@/types/bodyMetrics';
import {
  weightSeries,
  weightTrendOverDays,
} from '@/lib/bodyMetricsAnalysis';
import {
  photoToEvict,
  savePhotoCopy,
  savePhotosZip,
  listPhotos,
  type ProgressPhoto,
} from '@/lib/progressPhotos';
import { HeightCard, MeasurementTrendsCard, ScaleTrendsCard } from '@/components/BodyScaleCards';
import { localDateKey } from '@/utils/localDate';
import { useProgressPhoto } from '@/components/useProgressPhoto';
import './BodyMetricsPanel.css';
import { ltr } from '@/utils/bidi';

export function BodyMetricsPanel({ showTrend = true, onEdit }: { showTrend?: boolean; onEdit?: (date: string) => void } = {}) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const metrics = useBodyMetricsStore((s) => s.metrics);
  const remove = useBodyMetricsStore((s) => s.remove);
  // Photos are taken for today; back-dating an entry happens in the form.
  const photoDate = localDateKey(new Date());
  // v1.24 polish (#238 review): the quick button takes today's photo; the
  // log form takes one for its entry's date. Same hook, same paths.
  const quick = useProgressPhoto(photoDate);
  const [copyNotice, setCopyNotice] = useState<string | null>(null);
  const photoNotice = copyNotice ?? quick.notice;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [photosNonce, setPhotosNonce] = useState(0); // re-renders gallery
  // v1.22 (limelog#125) — a photo saved from a restored camera result
  // (App.tsx) while this panel is open shows up at once.
  useEffect(() => {
    const bump = () => setPhotosNonce((n) => n + 1);
    window.addEventListener('limelog:photos-changed', bump);
    return () => window.removeEventListener('limelog:photos-changed', bump);
  }, []);

  const unit = useUnitSystem();
  const isImperial = unit === 'imperial';

  // ── Derived ────────────────────────────────────────────────────────────
  const sorted = useMemo(
    () => [...metrics].sort((a, b) => (a.date < b.date ? 1 : -1)),
    [metrics],
  );
  const series = useMemo(() => weightSeries(metrics), [metrics]);
  const trend30 = useMemo(() => weightTrendOverDays(series, 30), [series]);

  // Photo list driven by nonce so save/delete refreshes synchronously. The
  // nonce is the intentional trigger — listPhotos() reads localStorage, which
  // has no reactive dep, so we bump photosNonce to force a re-read.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const photos = useMemo(() => listPhotos(), [photosNonce]);
  const photoForFormDate = quick.photo;

  // v1.2.1 — native capture via @capacitor/camera.
  //
  // Why this and not <input type="file" capture="environment">:
  // the file-input path used `<input>` + WebChromeClient.onShowFileChooser
  // to launch the camera intent. On low-memory Android devices the OS often
  // kills LimeLog's process while the camera app is in the foreground —
  // when the user finishes capturing, MainActivity is recreated, the
  // WebView reloads index.html, the React tree mounts fresh, and the
  // ValueCallback registered for the file picker is gone with the prior
  // process. Net symptom: app appears to "reload to home" after capture
  // and the photo is silently dropped.
  //
  // @capacitor/camera persists the capture URI on the native side and
  // re-delivers the result on Activity recreation. v1.22 (limelog#125): that
  // result does NOT resolve this Promise after process death (it died with
  // the old WebView); it arrives as App's `appRestoredResult` event, which
  // lib/restoredResult.ts handles, saving for the day put in PHOTO_DATE_KEY
  // (now by useProgressPhoto, for the date being captured). The plugin also applies width + quality at capture time, so we
  // skip the canvas resize on this path (savePhotoFromDataUrl bypasses it).
  //
  // Web path keeps using <input type="file"> + canvas pipeline — no
  // process-kill risk in a browser tab, and Capacitor.isNativePlatform()
  // gates the plugin call so non-Android builds don't fail at import.
  // v1.22 (limelog#126) — with the gallery full, a new day's photo deletes
  // the oldest. Said BEFORE the camera opens, with the chance to keep a copy
  // (Cancel, then save it) instead of a notice after it is gone.
  async function handleSaveAll() {
    setCopyNotice(null);
    try {
      const saved = await savePhotosZip();
      if (saved) setCopyNotice(t('body.photoCopySaved', { name: saved.name }));
    } catch (err) {
      console.warn('[photos] save all failed:', err);
      setCopyNotice(t('body.photoCopyFailed'));
    }
  }

  async function handleSaveCopy(p: ProgressPhoto) {
    setCopyNotice(null);
    try {
      const name = await savePhotoCopy(p);
      if (name) setCopyNotice(t('body.photoCopySaved', { name }));
    } catch (err) {
      console.warn('[photos] save copy failed:', err);
      setCopyNotice(t('body.photoCopyFailed'));
    }
  }

  // Web: the file input. Asks before the picker when the gallery is full.
  async function handlePhotoCapture(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) await quick.saveFile(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  // ── Render ─────────────────────────────────────────────────────────────
  return (
    <div className="body-metrics-panel">
      {/* v1.19 (LL#104) — height, its log and BMI. */}
      <HeightCard />

      {/* v1.19 (LL#104) — a chart per smart-scale metric that has readings. */}
      <ScaleTrendsCard />

      {/* v2 (limelog#257) — a trend per tape measurement. */}
      <MeasurementTrendsCard />

      {/* Trend chart — suppressed when the page renders its own summary card
          (BodyMetricsSummaryCard) so we don't show two weight charts. */}
      {showTrend && (
      <Card padding="md">
        <div className="body-metrics-section__header">
          <h3 className="body-metrics-section__title">{t('body.weightTrend')}</h3>
          {trend30 && (
            <span
              className={`body-metrics-trend-pill ${
                trend30.deltaKg < -0.2
                  ? 'is-down'
                  : trend30.deltaKg > 0.2
                    ? 'is-up'
                    : 'is-flat'
              }`}
            >
              {trend30.deltaKg > 0 ? '+' : ''}
              {isImperial
                ? ltr(`${formatNumber(kgToLb(trend30.deltaKg), 1, true)} lb`)
                : ltr(`${formatNumber(trend30.deltaKg, 1, true)} kg`)}{' '}
              {t('body.overDays', { days: trend30.days })}
            </span>
          )}
        </div>
        {series.length === 0 ? (
          <p className="body-metrics-empty">
            {t('body.logToSeeTrend')}
          </p>
        ) : (
          <WeightChart series={series} isImperial={isImperial} />
        )}
      </Card>
      )}

      {/* Recent entries */}
      {sorted.length > 0 && (
        <Card padding="md">
          <h3 className="body-metrics-section__title">{t('body.recentEntries')}</h3>
          <div className="body-metrics-list">
            {sorted.slice(0, 10).map((row) => (
              <div key={row.id} className="body-metrics-list__row">
                {onEdit ? (
                  <button type="button" className="body-metrics-list__date body-metrics-list__edit" onClick={() => onEdit(row.date)}>
                    {formatDayKey(row.date)}
                  </button>
                ) : (
                  <div className="body-metrics-list__date">{formatDayKey(row.date)}</div>
                )}
                <div className="body-metrics-list__values">
                  {row.weightKg != null && (
                    <span>{formatWeight(row.weightKg, unit)}</span>
                  )}
                  {row.waistCm != null && (
                    <span className="body-metrics-list__meta">
                      {t('body.waist')} {formatLength(row.waistCm, unit)}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className="body-metrics-list__delete"
                  aria-label={t('body.deleteEntryConfirm', { date: formatDayKey(row.date) })}
                  onClick={async () => {
                    if (await confirm({ message: t('body.deleteEntryConfirm', { date: formatDayKey(row.date) }) })) {
                      remove(row.id);
                    }
                  }}
                >
                  <Trash2 size={14} aria-hidden />
                </button>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Photos */}
      <Card padding="md">
        <div className="body-metrics-section__header">
          <h3 className="body-metrics-section__title">{t('body.progressPhotos')}</h3>
          <span className="body-metrics-section__subtle">{t('body.localOnly')}</span>
        </div>
        <div className="body-metrics-photo-capture">
          {quick.native ? (
            // v1.2.1 — native capture button. Uses @capacitor/camera so the
            // capture survives process kill while the camera app is in the
            // foreground (Android low-memory devices were silently losing
            // photos via the <input type="file"> path).
            <button
              type="button"
              className="body-metrics-photo-label"
              onClick={() => { setCopyNotice(null); void quick.captureNative('camera'); }}
            >
              <Camera size={14} aria-hidden /> {t('body.captureFor', { date: formatDayKey(photoDate) })}
            </button>
          ) : (
            <>
              <input
                ref={fileInputRef}
                id="body-metrics-photo-input"
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handlePhotoCapture}
                onClick={(e) => {
                  // v1.22 (limelog#126): ask before the picker when full.
                  if (!photoToEvict(photoDate)) return;
                  e.preventDefault();
                  void quick.okToEvict().then((ok) => ok && fileInputRef.current?.click());
                }}
                className="body-metrics-photo-input"
              />
              <label htmlFor="body-metrics-photo-input" className="body-metrics-photo-label">
                <Camera size={14} aria-hidden /> {t('body.captureFor', { date: formatDayKey(photoDate) })}
              </label>
            </>
          )}
          {photoForFormDate && (
            <span className="body-metrics-photo-existing">
              {t('body.photoOverwrite')}
            </span>
          )}
        </div>
        {photoNotice && (
          <div className="body-metrics-photo-notice" role="status">
            {photoNotice}
          </div>
        )}
        {photos.length === 0 ? (
          <p className="body-metrics-empty">
            {t('body.noPhotos')}
          </p>
        ) : (
          <>
          {photos.length > 1 && (
            <button type="button" className="body-metrics-photo-saveall" onClick={() => void handleSaveAll()}>
              <Download size={14} aria-hidden /> {t('body.savePhotosZip')}
            </button>
          )}
          <div className="body-metrics-photo-grid">
            {photos.map((p) => (
              <figure key={p.date} className="body-metrics-photo">
                <img src={p.dataUrl} alt={t('body.photoAlt', { date: formatDayKey(p.date) })} loading="lazy" />
                <figcaption className="body-metrics-photo__caption">
                  <span className="body-metrics-photo__date">{formatDayKey(p.date)}</span>
                  <button
                    type="button"
                    className="body-metrics-photo__delete"
                    aria-label={t('body.savePhotoCopy', { date: formatDayKey(p.date) })}
                    title={t('body.savePhotoCopy', { date: formatDayKey(p.date) })}
                    onClick={() => void handleSaveCopy(p)}
                  >
                    <Download size={12} aria-hidden />
                  </button>
                  <button
                    type="button"
                    className="body-metrics-photo__delete"
                    aria-label={t('body.deletePhotoConfirm', { date: formatDayKey(p.date) })}
                    onClick={() => void quick.remove(p.date)}
                  >
                    <Trash2 size={12} aria-hidden />
                  </button>
                </figcaption>
              </figure>
            ))}
          </div>
          </>
        )}
      </Card>
    </div>
  );
}

// ── WeightChart ────────────────────────────────────────────────────────────
//
// Inline SVG line chart for the weight series + 7d MA overlay. No
// third-party charting lib — keeps the bundle slim and matches the LoadChart
// / OneRMChart pattern already in the codebase.

interface WeightChartProps {
  series: ReturnType<typeof weightSeries>;
  isImperial: boolean;
}

function WeightChart({ series, isImperial }: WeightChartProps) {
  const { t } = useTranslation();
  const w = 320;
  const h = 140;
  const padL = 24;
  const padR = 8;
  const padT = 12;
  const padB = 22;

  // Limit to last 90 entries so the chart stays readable.
  const data = series.slice(-90);
  const xs = data.map((_, i) => i);
  const ys = data.map((p) => p.weightKg);
  const minY = Math.min(...ys) - 0.5;
  const maxY = Math.max(...ys) + 0.5;
  const xRange = Math.max(1, xs.length - 1);
  const yRange = Math.max(0.5, maxY - minY);

  function scaleX(i: number): number {
    return padL + (i / xRange) * (w - padL - padR);
  }
  function scaleY(v: number): number {
    return padT + (1 - (v - minY) / yRange) * (h - padT - padB);
  }

  const linePath = data
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${scaleX(i)},${scaleY(p.weightKg)}`)
    .join(' ');
  const maPath = data
    .filter((p) => p.ma7 != null)
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${scaleX(data.indexOf(p))},${scaleY(p.ma7!)}`)
    .join(' ');

  const displayMin = formatNumber(isImperial ? kgToLb(minY) : minY, 0);
  const displayMax = formatNumber(isImperial ? kgToLb(maxY) : maxY, 0);

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      width="100%"
      className="body-metrics-chart"
      role="img"
      aria-label={t('body.weightChart')}
    >
      <text x={padL - 4} y={padT + 4} className="body-metrics-chart__axis" textAnchor="end">
        {displayMax}
      </text>
      <text x={padL - 4} y={h - padB} className="body-metrics-chart__axis" textAnchor="end">
        {displayMin}
      </text>
      <path d={linePath} fill="none" className="body-metrics-chart__line" />
      {maPath && <path d={maPath} fill="none" className="body-metrics-chart__ma" />}
    </svg>
  );
}
