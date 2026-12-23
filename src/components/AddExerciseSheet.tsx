import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Search } from 'lucide-react';
import { Sheet } from '@/components/kit/Sheet';
import type { Exercise } from '@/types/program';
import './SwapExerciseSheet.css';
import { exerciseLabel } from '@/i18n/names';
import { byExerciseLabel, exerciseMatches, muscleLabel, muscleMatches } from '@/i18n/nameSearch';

// v1.22 (limelog#149, M part) — add an exercise to the workout in progress
// (an empty workout starts with none). The swap sheet's look and layout; the
// whole library, searchable by name or muscle.
export function AddExerciseSheet({ exercises, onPick, onClose }: {
  exercises: Exercise[];
  onPick: (exerciseId: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return exercises
      .filter((e) => !e.archived && (!q || exerciseMatches(e.name, q) || muscleMatches(e.primaryMuscle, q)))
      .sort(byExerciseLabel);
  }, [exercises, query]);

  return (
    <Sheet open variant="full" title={t('log.addExercise')} onClose={onClose}>
      <div className="swap-sheet">
        <label className="kit-search">
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            className="kit-search__input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('exlib.searchPlaceholder')}
            aria-label={t('exlib.searchPlaceholder')}
          />
        </label>
      <ul className="swap-sheet__list">
        {list.map((ex) => (
          <li key={ex.id}>
            <button type="button" className="swap-sheet__item" onClick={() => onPick(ex.id)}>
              <span className="swap-sheet__item-name">{exerciseLabel(ex.name)}</span>
              <span className="swap-sheet__item-meta">{muscleLabel(ex.primaryMuscle)}</span>
            </button>
          </li>
        ))}
      </ul>
        {list.length === 0 && <div className="swap-sheet__empty">{t('log.swapNoMatch')}</div>}
      </div>
    </Sheet>
  );
}
