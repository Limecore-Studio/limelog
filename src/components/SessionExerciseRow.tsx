import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useProgramStore } from '@/store/programStore';
import { useUserStore } from '@/store/userStore';
import { WeightInput } from '@/components/WeightInput';
import { NumberInput } from '@/components/NumberInput';
import { MoreMenu } from '@/components/kit/Menu';
import { Field, TextField } from '@/components/kit/Form';
import { PickerField } from '@/components/kit/PickerField';
import type { SessionExercise } from '@/types/program';
import './SessionExerciseRow.css';
import { exerciseLabel } from '@/i18n/names';
import { ltr } from '@/utils/bidi';

interface Props {
  sessionExercise: SessionExercise;
  onChange: (updates: Partial<SessionExercise>) => void;
  /** `row`: this row's element, so focus can move to its neighbour. */
  onRemove: (row: Element) => void;
}

export function SessionExerciseRow({ sessionExercise: se, onChange, onRemove }: Props) {
  const { t } = useTranslation();
  const exercises = useProgramStore((s) => s.exercises);
  const [open, setOpen] = useState(false);
  const unit = useUserStore((s) => s.profile.unitPreference);
  const id = useId();
  const row = useRef<HTMLDivElement>(null);

  const exercise = exercises.find((e) => e.id === se.exerciseId);
  const name = exercise ? exerciseLabel(exercise.name) : t('log.unknownExercise');

  return (
    <div className="se-row" ref={row}>
      <div className="se-row__top">
        <button type="button" className="se-row__name-btn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <span className="se-row__name">{name}</span>
          <span className="se-row__targets">{ltr(`${se.targetSets}×${se.targetReps}${se.targetRpe ? ` @${t('log.colRpe')}${se.targetRpe}` : ''}`)}</span>
        </button>
        {/* limelog#355 (LL-8). No Move up/down: the order cannot be changed. */}
        <MoreMenu
          label={t('program.phaseActions', { name })}
          items={[
            { label: t('library.edit'), onSelect: () => setOpen(true) },
            { label: t('library.remove'), danger: true, onSelect: () => onRemove(row.current!) },
          ]}
        />
      </div>

      {open && (
        <div className="se-row__form">
          <PickerField
            label={t('progress.exercise')}
            value={se.exerciseId}
            // v1.22 (limelog#122): archived ones only as the current pick.
            options={exercises.filter((ex) => !ex.archived || ex.id === se.exerciseId).map((ex) => ({ value: ex.id, label: exerciseLabel(ex.name) }))}
            onChange={(exerciseId) => onChange({ exerciseId })}
          />

          <div className="se-row__fields">
            <Field label={t('log.sets')} htmlFor={`${id}-sets`}>
              <NumberInput id={`${id}-sets`} className="kit-input" whole min={1} step={1} value={se.targetSets}
                // 2.0.1: an emptied field keeps the last count; it used to save 0 sets.
                onValue={(n) => { if (n !== null) onChange({ targetSets: n }); }} />
            </Field>
            <TextField label={t('log.colReps')} value={se.targetReps} placeholder={t('log.repsPlaceholder')}
              onChange={(targetReps) => onChange({ targetReps })} />
            <Field label={t('log.colRpe')} htmlFor={`${id}-rpe`}>
              <NumberInput id={`${id}-rpe`} className="kit-input" min={6} max={10} step={0.5} value={se.targetRpe}
                onValue={(n) => onChange({ targetRpe: n ?? undefined })} />
            </Field>
            {/* v1.18.1 (LimeLog#78) — in the user's unit, like the set field
                (#71). An lb user typed 225 here and it was stored, and then
                prefilled into every set, as 225 kg. Storage stays kg. */}
            <Field label={t('log.targetWeight', { unit })} htmlFor={`${id}-weight`}>
              <WeightInput
                id={`${id}-weight`}
                className="kit-input"
                weightKg={se.targetWeight}
                unit={unit}
                step={2.5}
                onChange={(kg) => onChange({ targetWeight: kg ?? undefined })}
              />
            </Field>
            <Field label={t('log.restSecs')} htmlFor={`${id}-rest`}>
              <NumberInput id={`${id}-rest`} className="kit-input" whole step={15} value={se.restSeconds}
                onValue={(n) => onChange({ restSeconds: n ?? undefined })} />
            </Field>
          </div>

          <TextField multiline label={t('log.notesPlaceholder')} value={se.notes ?? ''}
            onChange={(notes) => onChange({ notes })} />
        </div>
      )}
    </div>
  );
}
