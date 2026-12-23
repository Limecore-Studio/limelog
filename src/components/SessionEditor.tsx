import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useProgramStore } from '@/store/programStore';
import { useLogStore } from '@/store/logStore';
import { useConfirm } from '@/components/confirmContext';
import { sessionHasWorkouts } from '@/lib/exerciseRefs';
import type { SessionTemplate } from '@/types/program';
import { RowActions } from '@/components/kit/Menu';
import { SessionForm, DAY_KEYS } from '@/components/SessionForm';
import './SessionEditor.css';
import { shownName } from '@/i18n/names';

/** One session in a phase. limelog#355 (LL-8): the row opens the editor; ⋯ has
 *  Edit and Delete. */
export function SessionEditor({ session }: { session: SessionTemplate }) {
  const { t } = useTranslation();
  const deleteSession = useProgramStore((s) => s.deleteSession);
  const confirm = useConfirm();
  const [editing, setEditing] = useState(false);
  const name = shownName(session);

  // v1.22 (limelog#121) — asks first, as deleting a phase does, and keeps a
  // session with workouts logged (retired) so History still names them and
  // one in progress can still be finished.
  async function handleDelete() {
    if (!(await confirm({ message: t('program.deleteSessionConfirm', { name }), confirmLabel: t('common.delete') }))) return;
    deleteSession(session.id, sessionHasWorkouts(session.id, useLogStore.getState().sessionLogs));
  }

  return (
    <div className="session-editor">
      <button type="button" className="session-editor__toggle" aria-haspopup="dialog" onClick={() => setEditing(true)}>
        <span className="session-editor__name">{name}</span>
        <span className="session-editor__day">{t(`program.days.${DAY_KEYS[session.dayOfWeek]}`)}</span>
      </button>
      <RowActions
        label={t('program.phaseActions', { name })}
        editLabel={t('library.edit')}
        onEdit={() => setEditing(true)}
        deleteLabel={t('common.deleteDots')}
        onDelete={() => void handleDelete()}
      />
      {editing && <SessionForm session={session} onClose={() => setEditing(false)} />}
    </div>
  );
}
