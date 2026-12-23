import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Exercise, SessionExercise } from '@/types/program';
import { Sheet } from '@/components/kit/Sheet';
import { PlateBar } from '@/components/PlateBar';
import { usesBarbell, type Unit } from '@/utils/plateMath';
import './WeightUpModal.css';
import { toDisplayWeight } from '@/utils/helpers';
import { exerciseLabel } from '@/i18n/names';
import { ltr } from '@/utils/bidi';

export interface QualifyingExercise {
  se: SessionExercise;
  exercise: Exercise;
  increment: number;
  /** The new target: what was lifted plus the increase (limelog#290). */
  nextKg: number;
  sessionId: string;
}

interface Props {
  qualifying: QualifyingExercise[];
  /** v1.14 Item 13 — the modal used to hardcode "kg" in its increment line,
   *  which was wrong on an lb account. Threading the real unit through is the
   *  same change as drawing the bar, so it is made here rather than left. */
  unit: Unit;
  /** Cast Iron only: the bay is that theme's idea, not a universal one. */
  showBay?: boolean;
  onConfirm: (confirmedSeIds: string[]) => void;
  onSkip: () => void;
  /** ×, Back and Escape: the workout stays open and unfinished. */
  onClose: () => void;
}

export function WeightUpModal({ qualifying, unit, showBay = false, onConfirm, onSkip, onClose }: Props) {
  const { t } = useTranslation();
  const [checked, setChecked] = useState<Set<string>>(new Set(qualifying.map((q) => q.se.id)));

  function toggle(seId: string) {
    setChecked((prev) => {
      const next = new Set(prev);
      next.has(seId) ? next.delete(seId) : next.add(seId);
      return next;
    });
  }

  return (
    <Sheet
      open
      title={t('progress.readyToProgress')}
      onClose={onClose}
      actions={
        <>
          <button type="button" className="kit-btn kit-btn--text" onClick={onSkip}>{t('log.skip')}</button>
          <button type="button" className="kit-btn kit-btn--primary" onClick={() => onConfirm(Array.from(checked))}>
            {t('progress.applyFinish')}
          </button>
        </>
      }
    >
      <div className="weight-up-modal">
        <p className="weight-up-modal__body">
          {t('progress.weightUpBody')}
        </p>
      <div className="weight-up-modal__list">
        {qualifying.map((q) => {
          // v1.14 Item 13 — "+2.5 kg" is a number; the bay is what it will
          // feel like to walk up to. The NEW total, not the old one: this
          // modal is asking you to agree to next week's bar.
          const nextKg = q.nextKg;
          const bay = showBay && usesBarbell(q.exercise.equipment);
          return (
            <label key={q.se.id} className="weight-up-modal__item">
              <input
                type="checkbox"
                className="weight-up-modal__checkbox"
                checked={checked.has(q.se.id)}
                onChange={() => toggle(q.se.id)}
              />
              <div className="weight-up-modal__item-info">
                <span className="weight-up-modal__item-name">{exerciseLabel(q.exercise.name)}</span>
                <span className="weight-up-modal__item-increment">
                  {ltr(`+${toDisplayWeight(q.increment, unit)} ${unit}`)}
                </span>
                {bay && (
                  <PlateBar
                    total={toDisplayWeight(nextKg, unit)}
                    unit={unit}
                    size="sm"
                    showReadout={false}
                  />
                )}
              </div>
            </label>
          );
        })}
      </div>
      </div>
    </Sheet>
  );
}
