import './FatigueRating.css';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { rovingKeys } from '@/lib/rovingKeys';

interface Props {
  value: number | null;
  onChange: (v: number) => void;
}

export function FatigueRating({ value, onChange }: Props) {
  const { t } = useTranslation();
  const labelId = useId();
  return (
    <div className="fatigue">
      <span className="fatigue__label" id={labelId}>{t('progress.sessionFatigue')}</span>
      <div className="fatigue__dots" role="radiogroup" aria-labelledby={labelId} onKeyDown={rovingKeys}>
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            tabIndex={n === (value ?? 1) ? 0 : -1}
            className={`fatigue__dot${value === n ? ' fatigue__dot--active' : ''}${value !== null && n <= value ? ' fatigue__dot--filled' : ''}`}
            onClick={() => onChange(n)}
            aria-label={t('progress.fatigueRating', { n })}
          >
            {n}
          </button>
        ))}
      </div>
      {value !== null && (
        <span className="fatigue__hint">
          {t(value <= 4 ? 'progress.fatigueHint.fresh' : value <= 6 ? 'progress.fatigueHint.moderate' : value <= 8 ? 'progress.fatigueHint.hard' : 'progress.fatigueHint.veryHigh')}
        </span>
      )}
    </div>
  );
}
