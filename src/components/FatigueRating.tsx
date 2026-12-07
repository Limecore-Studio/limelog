import './FatigueRating.css';
import { useTranslation } from 'react-i18next';

interface Props {
  value: number | null;
  onChange: (v: number) => void;
}

export function FatigueRating({ value, onChange }: Props) {
  const { t } = useTranslation();
  return (
    <div className="fatigue">
      <span className="fatigue__label">{t('progress.sessionFatigue')}</span>
      <div className="fatigue__dots">
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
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
