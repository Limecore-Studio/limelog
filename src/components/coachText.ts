// v2 Coach (limelog#256): the sentences. The engine (lib/coach) returns a
// reason code and numbers in kilograms; the words, the unit and the number
// format are applied here.

import type { TFunction } from 'i18next';
import { formatWeight } from '@/utils/helpers';
import { formatNumber } from '@/utils/numberFormat';
import type { Suggestion } from '@/lib/coach/progression';
import type { Plateau } from '@/lib/coach/plateau';
import { ltr } from '@/utils/bidi';

/** "3×8 @ 82.5 kg", or "3×8" for a bodyweight exercise. */
export function targetLine(weightKg: number | null, reps: number, sets: number, unit: 'kg' | 'lb'): string {
  return ltr(weightKg == null ? `${sets}×${reps}` : `${sets}×${reps} @ ${formatWeight(weightKg, unit)}`);
}

export function suggestionReason(t: TFunction, s: Suggestion, unit: 'kg' | 'lb'): string {
  const d = s.reason.data;
  const lastW = d.lastWeightKg;
  return t(`coach.reason.${s.reason.code}`, {
    // The weight the sentence is about: the one last time, except after a
    // deload (rebuild) where it is the weight to go back to.
    weight: formatWeight(s.reason.code === 'rebuild' && s.weightKg != null ? s.weightKg : (lastW ?? 0), unit),
    inc: d.incKg != null ? formatWeight(d.incKg, unit) : '',
    min: d.range.min,
    max: d.range.max,
    lastReps: d.lastReps,
    lastSets: d.lastSets,
    sets: s.sets,
    days: d.days ?? 0,
    pct: d.pct ?? 0,
    rpe: d.rpe != null ? formatNumber(d.rpe, 1) : '',
  });
}

export function plateauReason(t: TFunction, p: Plateau): string {
  // limelog#280: a bodyweight lift has no weight to take off.
  const key = p.deload.weightKg == null ? 'coach.plateauBodyweight' : 'coach.plateau';
  return t(key, { sessions: p.sessions, days: p.days, pct: p.deload.pct });
}
