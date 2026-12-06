/**
 * Cast Iron theme — plate math.
 *
 * Pure module: no store access, no React, no side effects (the two label
 * functions read the i18n language, LimeLog#196). Everything the
 * plate bay draws comes from solvePlates().
 *
 * Rules:
 *   1. The big plate is 20 kg or 45 lb. Never 25 kg — calibrated competition
 *      plates belong to a different theme.
 *   2. Heaviest plate sits against the collar, descending outward. Greedy
 *      descending fill makes that ordering true by construction rather than
 *      by a sort afterwards.
 *   3. Both sleeves mirror; the left sleeve is this array reversed.
 *   4. A leftover no plate can make is returned as `remainder` and drawn as a
 *      tape chip. Never silently dropped.
 *   5. Unit follows profile.unitPreference. Stored data stays canonical — only
 *      the drawing and the label convert.
 *
 * Arithmetic runs in integer hundredths. Subtracting 2.5 and 1.25 in floating
 * point strands a ~1e-14 remainder, which would light the tape chip on a
 * perfectly clean load.
 */

import i18n from '@/i18n';
import { formatNumber } from '@/utils/numberFormat';

export type Unit = 'kg' | 'lb';

export interface PlateSpec {
  /** Plate weight in `unit`. */
  weight: number;
  /** Real plate diameter, mm — the reason 145 kg and 100 kg look different. */
  diameterMm: number;
  /** Drawn height at size 'lg', px. */
  heightPx: number;
  /** Drawn thickness, px. */
  thicknessPx: number;
}

export const BAR_WEIGHT: Record<Unit, number> = { kg: 20, lb: 45 };

/** Smallest plate in the inventory — the granularity of any load. */
export const SMALLEST_PLATE: Record<Unit, number> = { kg: 1.25, lb: 2.5 };

/** Descending. Order matters: it is both the greedy order and the collar-out order. */
export const PLATE_INVENTORY: Record<Unit, PlateSpec[]> = {
  kg: [
    { weight: 20, diameterMm: 450, heightPx: 90, thicknessPx: 13 },
    { weight: 15, diameterMm: 400, heightPx: 80, thicknessPx: 11 },
    { weight: 10, diameterMm: 325, heightPx: 65, thicknessPx: 9 },
    { weight: 5, diameterMm: 228, heightPx: 46, thicknessPx: 7 },
    { weight: 2.5, diameterMm: 190, heightPx: 38, thicknessPx: 5 },
    { weight: 1.25, diameterMm: 160, heightPx: 32, thicknessPx: 4 },
  ],
  lb: [
    { weight: 45, diameterMm: 450, heightPx: 90, thicknessPx: 13 },
    { weight: 35, diameterMm: 405, heightPx: 81, thicknessPx: 11 },
    { weight: 25, diameterMm: 350, heightPx: 70, thicknessPx: 9 },
    { weight: 10, diameterMm: 250, heightPx: 50, thicknessPx: 7 },
    { weight: 5, diameterMm: 200, heightPx: 40, thicknessPx: 5 },
    { weight: 2.5, diameterMm: 160, heightPx: 32, thicknessPx: 4 },
  ],
};

export interface PlateStack {
  /** Collar → outside, heaviest first. Left sleeve renders this reversed. */
  plates: PlateSpec[];
  /** Load on one sleeve, in `unit`. */
  perSide: number;
  /** Unmakeable leftover on one sleeve. 0 for a clean load. */
  remainder: number;
  total: number;
  barWeight: number;
  unit: Unit;
  /** total <= barWeight — draw a bare bar. */
  barOnly: boolean;
}

const toCenti = (n: number) => Math.round(n * 100);
const fromCenti = (n: number) => n / 100;

export function solvePlates(
  total: number,
  unit: Unit,
  barWeight: number = BAR_WEIGHT[unit],
): PlateStack {
  const barOnly = !Number.isFinite(total) || total <= barWeight;
  if (barOnly) {
    return { plates: [], perSide: 0, remainder: 0, total, barWeight, unit, barOnly: true };
  }

  // Odd totals cannot be split evenly across two sleeves; the leftover
  // surfaces as `remainder` rather than being rounded away silently.
  let perSideCenti = Math.round(toCenti(total - barWeight) / 2);
  const perSide = fromCenti(perSideCenti);

  const plates: PlateSpec[] = [];
  for (const spec of PLATE_INVENTORY[unit]) {
    const specCenti = toCenti(spec.weight);
    let n = Math.floor(perSideCenti / specCenti);
    while (n-- > 0) {
      plates.push(spec);
      perSideCenti -= specCenti;
    }
  }

  return {
    plates,
    perSide,
    remainder: fromCenti(perSideCenti),
    total,
    barWeight,
    unit,
    barOnly: false,
  };
}

// LimeLog#196: in the app's language, with its decimal mark. Up to two
// decimals, so a 1.25 plate is not shown as 1.3.
function trim(n: number): string {
  return formatNumber(Math.round(n * 100) / 100, 2);
}

/** "BAR 20 + 20 + 20 + 2.5 PER SIDE" — real text under the bay, not an image. */
/**
 * What a list of plate weights adds to the bar — BOTH sleeves.
 *
 * v1.14 Item 13. Lives here rather than in PlateKeypad because "a plate is a
 * pair" is a fact about barbells, not about a keypad, and `solvePlates`
 * already halves in the other direction two functions up. One place knows it.
 *
 * Summed in hundredths: 1.25 + 1.25 + 2.5 in binary floating point is not 5,
 * and a bar reading 99.99999 kg is absurd.
 */
export function pairLoad(plateWeights: number[]): number {
  return plateWeights.reduce((n, w) => n + Math.round(w * 200), 0) / 100;
}

/** The readout under the bar. Sentence case in every catalogue: the CSS
 *  (.plate-bar__stack) sets it in capitals, per the language's own rules. */
export function stackLabel(stack: PlateStack): string {
  const unit = stack.unit;
  if (stack.barOnly) return i18n.t('plate.barOnly', { weight: trim(stack.barWeight), unit });
  const label = i18n.t('plate.stack', {
    bar: trim(stack.barWeight),
    plates: stack.plates.map((p) => trim(p.weight)).join(' + '),
  });
  return stack.remainder > 0
    ? `${label} ${i18n.t('plate.unmade', { weight: trim(stack.remainder) })}`
    : label;
}

/** Screen-reader label. Never let the drawing be the only representation. */
export function stackAriaLabel(stack: PlateStack): string {
  const kg = stack.unit === 'kg';
  return stack.barOnly
    ? i18n.t(kg ? 'plate.ariaEmptyKg' : 'plate.ariaEmptyLb', { weight: trim(stack.barWeight) })
    : i18n.t(kg ? 'plate.ariaLoadedKg' : 'plate.ariaLoadedLb', { weight: trim(stack.total) });
}

const KG_PER_LB = 0.45359237;

/** Converts, then snaps to the nearest achievable load in the target unit. */
export function convertLoad(value: number, from: Unit, to: Unit): number {
  if (from === to) return value;
  const raw = to === 'lb' ? value / KG_PER_LB : value * KG_PER_LB;
  const step = SMALLEST_PLATE[to] * 2; // both sleeves
  return Math.round(raw / step) * step;
}

/**
 * Does this exercise get a bay at all? Barbell movements only — a bay on a
 * cable row would be a drawing of something that is not there.
 */
export function usesBarbell(equipment: string | undefined): boolean {
  return equipment === 'barbell';
}
