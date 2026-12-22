import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useProgramStore } from '@/store/programStore';
import { useUserStore } from '@/store/userStore';
import { WeightInput } from '@/components/WeightInput';
import { NumberInput } from '@/components/NumberInput';
import type { Program, SessionExercise } from '@/types/program';
import { Trash2 } from 'lucide-react';
import './SessionExerciseRow.css';
import { focusAfterDelete, offerUndo } from '@/components/undo';
import { exerciseLabel } from '@/i18n/names';

interface Props {
  sessionExercise: SessionExercise;
  sessionId: string;
  program: Program;
}

export function SessionExerciseRow({ sessionExercise: se, sessionId, program: _ }: Props) {
  const { t } = useTranslation();
  const { exercises, updateSessionExercise, removeSessionExercise } = useProgramStore();
  const [open, setOpen] = useState(false);
  const unit = useUserStore((s) => s.profile.unitPreference);

  const exercise = exercises.find((e) => e.id === se.exerciseId);

  // limelog#355 (LL-2): at once, with a way back.
  function remove(row: Element) {
    const session = useProgramStore.getState().programs.flatMap((p) => p.sessions).find((s) => s.id === sessionId);
    const at = session?.exercises.findIndex((e) => e.id === se.id) ?? 0;
    const list = row.parentElement;
    const shown = [...(list?.querySelectorAll('.se-row') ?? [])].indexOf(row);
    removeSessionExercise(sessionId, se.id);
    offerUndo('undo.removed', { name: exercise ? exerciseLabel(exercise.name) : t('log.unknownExercise') },
      () => useProgramStore.getState().restoreSessionExercise(sessionId, se, at));
    focusAfterDelete(list, '.se-row__name-btn', shown, '.session-editor__add');
  }

  return (
    <div className="se-row">
      <div className="se-row__top">
        <button className="se-row__name-btn" onClick={() => setOpen((v) => !v)}>
          <span className="se-row__name">{exercise ? exerciseLabel(exercise.name) : t('log.unknownExercise')}</span>
          <span className="se-row__targets">{se.targetSets}×{se.targetReps}{se.targetRpe ? ` @${t('log.colRpe')}${se.targetRpe}` : ''}</span>
        </button>
        <button className="se-row__del" onClick={(e) => remove(e.currentTarget.closest('.se-row')!)} aria-label={t('common.delete')}>
          <Trash2 size={12} />
        </button>
      </div>

      {open && (
        <div className="se-row__form">
          <select
            value={se.exerciseId}
            onChange={(e) => updateSessionExercise(sessionId, se.id, { exerciseId: e.target.value })}
          >
            {/* v1.22 (limelog#122): archived ones only as the current pick. */}
            {exercises.filter((ex) => !ex.archived || ex.id === se.exerciseId).map((ex) => (
              <option key={ex.id} value={ex.id}>{exerciseLabel(ex.name)}</option>
            ))}
          </select>

          <div className="se-row__fields">
            <label>{t('log.sets')}
              <NumberInput whole min={1} step={1} value={se.targetSets}
                onValue={(n) => updateSessionExercise(sessionId, se.id, { targetSets: n ?? 0 })} />
            </label>
            <label>{t('log.colReps')}
              <input type="text" value={se.targetReps} placeholder={t('log.repsPlaceholder')}
                onChange={(e) => updateSessionExercise(sessionId, se.id, { targetReps: e.target.value })} />
            </label>
            <label>{t('log.colRpe')}
              <NumberInput min={6} max={10} step={0.5} value={se.targetRpe}
                onValue={(n) => updateSessionExercise(sessionId, se.id, { targetRpe: n ?? undefined })} />
            </label>
            {/* v1.18.1 (LimeLog#78) — in the user's unit, like the set field
                (#71). An lb user typed 225 here and it was stored, and then
                prefilled into every set, as 225 kg. Storage stays kg. */}
            <label>{t('log.targetWeight', { unit })}
              <WeightInput
                weightKg={se.targetWeight}
                unit={unit}
                step={2.5}
                onChange={(kg) => updateSessionExercise(sessionId, se.id, { targetWeight: kg ?? undefined })}
              />
            </label>
            <label>{t('log.restSecs')}
              <NumberInput whole step={15} value={se.restSeconds}
                onValue={(n) => updateSessionExercise(sessionId, se.id, { restSeconds: n ?? undefined })} />
            </label>
          </div>

          <textarea
            rows={2}
            placeholder={t('log.notesPlaceholder')}
            value={se.notes ?? ''}
            onChange={(e) => updateSessionExercise(sessionId, se.id, { notes: e.target.value })}
          />
        </div>
      )}
    </div>
  );
}
