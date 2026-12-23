// ── v1.2 Body metrics analysis helpers ────────────────────────────────────
//
// Pure functions for the trend chart + leaderboard integration. No store
// coupling — every function takes its inputs explicitly so we can run them
// in tests / chart components / 1RM page without React-tree dependencies.

import type { BodyMetric } from '@/types/bodyMetrics';

/** Weight series — sorted oldest-first, only entries with weight set. */
interface WeightPoint {
  date: string;
  weightKg: number;
  /** 7-day trailing moving average. null until the 7th eligible entry. */
  ma7: number | null;
}

export function weightSeries(metrics: BodyMetric[]): WeightPoint[] {
  const rows = metrics
    .filter((m) => m.weightKg != null)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  const out: WeightPoint[] = [];
  for (let i = 0; i < rows.length; i++) {
    const window = rows.slice(Math.max(0, i - 6), i + 1);
    const ma7 =
      window.length >= 7
        ? window.reduce((s, x) => s + (x.weightKg ?? 0), 0) / window.length
        : null;
    out.push({ date: rows[i].date, weightKg: rows[i].weightKg!, ma7 });
  }
  return out;
}

/** Trend pill text — "−1.2 kg over 30d" / "+0.4 kg" / "Trending flat".
 *  Uses the last MA value vs the MA value ~windowDays ago. If we lack
 *  enough samples, returns null and the UI suppresses the pill. */
export function weightTrendOverDays(
  series: WeightPoint[],
  windowDays: number,
  now: Date = new Date(),
): { deltaKg: number; days: number } | null {
  if (series.length === 0) return null;
  const latest = series[series.length - 1];
  const since = new Date(now);
  since.setDate(since.getDate() - windowDays);
  // Format from LOCAL components — BodyMetric.date values are local YYYY-MM-DD.
  // toISOString() would convert to the UTC day and shift the window boundary
  // by up to a day for users east/west of UTC.
  const sinceKey =
    `${since.getFullYear()}-${String(since.getMonth() + 1).padStart(2, '0')}-${String(since.getDate()).padStart(2, '0')}`;
  // Find the earliest series point still within the window — that's our
  // baseline. Using the MA when available smooths the day-to-day jitter.
  const candidates = series.filter((p) => p.date >= sinceKey);
  if (candidates.length < 2) return null;
  const oldest = candidates[0];
  // Averages only when both ends have one (2.0.1): an average against a single
  // weigh-in halved the change over a first week.
  const smooth = oldest.ma7 != null && latest.ma7 != null;
  const baseline = smooth ? oldest.ma7! : oldest.weightKg;
  const tip = smooth ? latest.ma7! : latest.weightKg;
  const deltaKg = tip - baseline;
  // Compute actual day-span the window covered (may be less than windowDays
  // if the user just started logging).
  const days = Math.max(
    1,
    Math.round(
      (new Date(latest.date).getTime() - new Date(oldest.date).getTime()) /
        (1000 * 60 * 60 * 24),
    ),
  );
  return { deltaKg, days };
}

/** Strength-to-bodyweight ratio for the 1RM leaderboard.
 *  Returns null when the user has no weight logged OR the 1RM is unset. */
export function strengthToBodyweight(
  oneRepMax: number | null | undefined,
  bodyweightKg: number | null,
): number | null {
  if (!oneRepMax || !bodyweightKg) return null;
  return oneRepMax / bodyweightKg;
}

// ── v2 (limelog#257) — tape-measure trends ────────────────────────────────

export type GirthKey = 'chestCm' | 'waistCm' | 'hipsCm' | 'armsCm' | 'legsCm';

export const GIRTH_FIELDS: ReadonlyArray<{ key: GirthKey; labelKey: string }> = [
  { key: 'waistCm', labelKey: 'body.waist' },
  { key: 'chestCm', labelKey: 'body.chest' },
  { key: 'hipsCm', labelKey: 'body.hips' },
  { key: 'armsCm', labelKey: 'body.arms' },
  { key: 'legsCm', labelKey: 'body.legs' },
];

export interface SeriesPoint {
  date: string;
  value: number;
}

/** The days with this measurement, oldest first. */
export function girthSeries(metrics: BodyMetric[], key: GirthKey): SeriesPoint[] {
  return metrics
    .filter((m) => m[key] != null)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map((m) => ({ date: m.date, value: m[key]! }));
}

function dayNumber(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

/**
 * Change of a series from the last reading back to the latest one at least
 * `windowDays` earlier. When the series is shorter than the window, the
 * change runs from its first reading, over however many days that covers.
 * Counted from the last reading rather than from today, so a measurement
 * not retaken for a month still shows its last real change. Null when there
 * are fewer than two readings.
 */
export function seriesChange(
  points: SeriesPoint[],
  windowDays: number,
): { delta: number; days: number; from: string } | null {
  if (points.length < 2) return null;
  const last = points[points.length - 1];
  const lastDay = dayNumber(last.date);
  let base = points[0];
  for (let i = points.length - 2; i >= 0; i--) {
    if (lastDay - dayNumber(points[i].date) >= windowDays) {
      base = points[i];
      break;
    }
  }
  return { delta: last.value - base.value, days: lastDay - dayNumber(base.date), from: base.date };
}
