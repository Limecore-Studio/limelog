import { kgToLb, lbToKg } from '@/types/bodyMetrics';
import { formatLocale, formatNumber } from '@/utils/numberFormat';
import { ltr } from './bidi';

export function generateId(): string {
  return crypto.randomUUID();
}

export function cn(...classes: (string | undefined | null | false)[]): string {
  return classes.filter(Boolean).join(' ');
}

// Lift weights. The conversion itself lives in types/bodyMetrics.ts. This
// module used to carry its own kgToLb/lbToKg on a truncated 2.2046 that also
// rounded *inside* the conversion, so lbToKg(kgToLb(x)) !== x. Rounding belongs
// at the display boundary, once — and only one constant should exist.

/** A lift weight in the user's chosen unit, rounded for display.
 *  For call sites that render their own unit label (charts, table rows). */
export function toDisplayWeight(kg: number, unit: 'kg' | 'lb'): number {
  return Math.round((unit === 'lb' ? kgToLb(kg) : kg) * 10) / 10;
}

/** The inverse of toDisplayWeight: a weight typed in the user's unit, as the
 *  kilograms every set stores. Not rounded, so the 225 an lb user types reads
 *  back as 225 rather than as whatever a rounded kg value converts to
 *  (v1.18.1, LimeLog#71). */
export function fromDisplayWeight(value: number, unit: 'kg' | 'lb'): number {
  return unit === 'lb' ? lbToKg(value) : value;
}

/** What a set's weight field holds once the user has typed `text` into it:
 *  null when cleared, otherwise kilograms, never below zero. */
export function parseWeightInput(text: string, unit: 'kg' | 'lb'): number | null {
  const n = Number(text.replace(',', '.'));
  return text === '' || !Number.isFinite(n) ? null : fromDisplayWeight(Math.max(0, n), unit);
}

/** What a weight field shows for a stored weight: kilograms as stored
 *  (101.25 stays 101.25), pounds converted to one decimal, empty for none.
 *  The set field and the program editor's target share it (LimeLog#71, #78). */
export function weightFieldValue(kg: number | null | undefined, unit: 'kg' | 'lb'): number | '' {
  return kg == null ? '' : unit === 'kg' ? kg : toDisplayWeight(kg, unit);
}

/** A lift weight in the user's chosen unit, with the unit label. */
export function formatWeight(kg: number, unit: 'kg' | 'lb'): string {
  return ltr(`${formatNumber(toDisplayWeight(kg, unit))} ${unit}`);
}

// ── Cardio (v1.9 Item 4) ───────────────────────────────────────────────────

/**
 * A duration in whole seconds as a compact string: "45 min", "1 h 12 min".
 *
 * Under an hour the hour part is dropped rather than rendered as "0 h", and on
 * the hour the minutes are dropped rather than "1 h 0 min" — a stopwatch
 * reading is not a clock, and the zero units are noise.
 */
export function formatDuration(seconds: number): string {
  const totalMin = Math.max(0, Math.round(seconds / 60));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return ltr(`${m} min`);
  return ltr(m === 0 ? `${h} h` : `${h} h ${m} min`);
}

/**
 * A distance in metres, rendered in the user's system.
 *
 * Deliberately no separate distance preference: `unitPreference` already
 * records metric vs imperial for weight, and someone who thinks in pounds
 * thinks in miles. A second toggle would let the two disagree, which is a
 * setting nobody wants to own.
 */
export function formatDistance(meters: number, unit: 'kg' | 'lb'): string {
  if (unit === 'lb') return ltr(`${formatNumber(meters / 1609.344, 2)} mi`);
  return ltr(`${formatNumber(meters / 1000, 2)} km`);
}

// ── Locale-aware dates ─────────────────────────────────────────────────────

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString(formatLocale(), {
    weekday: 'short', day: 'numeric', month: 'short',
    // Last year's is told from this year's (2.0.1).
    year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  });
}

/** A calendar day stored as 'YYYY-MM-DD' (a PR, a body-metrics row, a
 *  photo), in the app's language: "6. Dez. 2026", "6 Dec 2026". Built from
 *  the parts in local time, because new Date('2026-12-06') is UTC midnight
 *  and reads as the 5th west of UTC (LimeLog#196). Anything else is returned
 *  as it is. */
export function formatDayKey(key: string, year: 'always' | 'unlessThisOne' = 'always'): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return key;
  const omit = year === 'unlessThisOne' && Number(m[1]) === new Date().getFullYear();
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString(formatLocale(), {
    day: 'numeric', month: 'short', year: omit ? undefined : 'numeric',
  });
}

/** A clock time in the app's language (v1.18.1, LimeLog#77): a bare
 *  toLocaleTimeString() follows the device, not the language the user chose. */
export function formatTime(when: string | number | Date): string {
  return new Date(when).toLocaleTimeString(formatLocale());
}

/** Localised weekday names, indexed 0 = Sunday to match Date.getDay() and the
 *  dayOfWeek fields stored on session templates.
 *
 *  Built from a known week (2024-01-07 was a Sunday) rather than a hardcoded
 *  list, so every locale — including ar, hi and zh — gets correct names for
 *  free. Computed per call: the language can change at runtime. */
export function weekdayNames(style: 'long' | 'short' | 'narrow'): string[] {
  const fmt = new Intl.DateTimeFormat(formatLocale(), { weekday: style });
  return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(2024, 0, 7 + i)));
}

export function getDayOfWeek(): 0 | 1 | 2 | 3 | 4 | 5 | 6 {
  return new Date().getDay() as 0 | 1 | 2 | 3 | 4 | 5 | 6;
}

