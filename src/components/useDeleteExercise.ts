import { useTranslation } from 'react-i18next';
import { useProgramStore } from '@/store/programStore';
import { useLogStore } from '@/store/logStore';
import { useConfirm } from '@/components/confirmContext';
import { exerciseInUse } from '@/lib/exerciseRefs';
import type { Exercise } from '@/types/program';
import { exerciseLabel } from '@/i18n/names';

// v1.22 (limelog#122) — removing an exercise from the library asks first. One
// that a program or a logged workout still refers to is archived, not removed:
// it is no longer offered, but history, Progress and the cloud push keep its
// name, and the program keeps the slot.
// v1.24 polish (limelog#231): 'remove' is for a built-in exercise (it can be
// added back from Browse), 'delete' for one the user created. Both confirm
// with a question title and a verb that names the object.
export function useDeleteExercise(): (ex: Pick<Exercise, 'id' | 'name'>, mode?: 'remove' | 'delete') => Promise<void> {
  const { t } = useTranslation();
  const confirm = useConfirm();
  return async (ex, mode = 'remove') => {
    const { programs, workoutTemplates, deleteExercise } = useProgramStore.getState();
    const inUse = exerciseInUse(ex.id, programs, useLogStore.getState().sessionLogs, workoutTemplates);
    const name = exerciseLabel(ex.name);
    const ok = mode === 'remove'
      ? await confirm({ title: t('library.removeTitle'), message: t('library.removeBody', { name }), confirmLabel: t('library.remove') })
      : await confirm({ title: t('library.deleteTitle'), message: t(inUse ? 'library.deleteInUseBody' : 'library.deleteBody', { name }), confirmLabel: t('library.deleteExercise') });
    if (!ok) return;
    deleteExercise(ex.id, inUse);
  };
}
