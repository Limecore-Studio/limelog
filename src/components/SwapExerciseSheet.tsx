import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Search, Undo2 } from 'lucide-react';
import { Sheet } from '@/components/kit/Sheet';
import type { Exercise } from '@/types/program';
import type { InjuryRestriction } from '@/types/user';
import { avoidRestriction, rankSubstitutes, searchExercises } from '@/lib/exerciseSwap';
import './SwapExerciseSheet.css';
import { exerciseLabel } from '@/i18n/names';
import { muscleLabel } from '@/i18n/nameSearch';

interface Props {
  current: Exercise;
  /** Set when `current` is already a swap: offers the way back. */
  programmed: Exercise | null;
  exercises: Exercise[];
  restrictions: InjuryRestriction[];
  onPick: (exerciseId: string) => void;
  onClose: () => void;
}

/**
 * v1.15 Item 8 — pick a substitute for one exercise in the open workout.
 * Suggestions first (lib/exerciseSwap.ts ranks them); search reaches the rest
 * of the library, including anything the suggestions deliberately left out.
 */
export function SwapExerciseSheet({ current, programmed, exercises, restrictions, onPick, onClose }: Props) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');

  const suggested = useMemo(
    () => rankSubstitutes(current, exercises, restrictions),
    [current, exercises, restrictions],
  );
  const results = useMemo(
    () => searchExercises(query, current, exercises),
    [query, current, exercises],
  );
  const list = query.trim() ? results : suggested;

  return (
    <Sheet open title={t('log.swapTitle')} onClose={onClose}>
      <div className="swap-sheet">
        <span className="swap-sheet__current">{exerciseLabel(current.name)}</span>
      <p className="swap-sheet__body">{t('log.swapBody')}</p>
      {programmed && (
        <button type="button" className="swap-sheet__back" onClick={() => onPick(programmed.id)}>
          <Undo2 size={14} aria-hidden="true" />
          <span>{t('log.swapBack', { name: exerciseLabel(programmed.name) })}</span>
        </button>
      )}

        <label className="kit-search">
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            className="kit-search__input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('log.swapSearch')}
            aria-label={t('log.swapSearch')}
          />
        </label>

      {!query.trim() && suggested.length > 0 && (
        <div className="swap-sheet__label">{t('log.swapSuggested')}</div>
      )}

      <ul className="swap-sheet__list">
        {list.map((ex) => {
          const avoid = avoidRestriction(ex, restrictions);
          return (
            <li key={ex.id}>
              <button type="button" className="swap-sheet__item" onClick={() => onPick(ex.id)}>
                <span className="swap-sheet__item-name">{exerciseLabel(ex.name)}</span>
                <span className="swap-sheet__item-meta">
                  {t(`library.pattern.${ex.movementPattern}`, { defaultValue: ex.movementPattern })} · {muscleLabel(ex.primaryMuscle)} · {t(`library.equip.${ex.equipment}`, { defaultValue: ex.equipment })}
                </span>
                {/* Only search can surface one of these. Shown rather than
                    hidden: the user may know better than the flag today. */}
                {avoid && <span className="swap-sheet__item-flag">{avoid.label}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {list.length === 0 && <div className="swap-sheet__empty">{t('log.swapNoMatch')}</div>}
      </div>
    </Sheet>
  );
}
