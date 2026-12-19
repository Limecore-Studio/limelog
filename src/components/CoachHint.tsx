// v2 Coach (limelog#256): the suggestion for next time, under the LAST line.
// It is only text. It never fills a field, logs a set or changes the plan.

import { useTranslation } from 'react-i18next';
import type { CoachResult } from '@/lib/coach/forExercise';
import { plateauReason, suggestionReason, targetLine } from './coachText';
import './CoachHint.css';

export function CoachHint({ coach, unit }: { coach: CoachResult; unit: 'kg' | 'lb' }) {
  const { t } = useTranslation();
  const { suggestion, plateau } = coach;
  if (plateau) {
    return (
      <div className="coach-hint coach-hint--deload">
        <span className="coach-hint__label">{t('coach.deloadLabel')}</span>
        <span className="coach-hint__target">
          {targetLine(plateau.deload.weightKg, plateau.deload.reps, plateau.deload.sets, unit)}
        </span>
        <span className="coach-hint__why">{plateauReason(t, plateau)}</span>
      </div>
    );
  }
  if (!suggestion) return null;
  return (
    <div className="coach-hint">
      <span className="coach-hint__label">{t('coach.label')}</span>
      <span className="coach-hint__target">{targetLine(suggestion.weightKg, suggestion.reps, suggestion.sets, unit)}</span>
      <span className="coach-hint__why">{suggestionReason(t, suggestion, unit)}</span>
    </div>
  );
}
