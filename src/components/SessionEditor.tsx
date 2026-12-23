import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useProgramStore } from '@/store/programStore';
import { useLogStore } from '@/store/logStore';
import { useConfirm } from '@/components/confirmContext';
import { sessionHasWorkouts } from '@/lib/exerciseRefs';
import type { Program, SessionTemplate, DayOfWeek, WorkoutTemplate } from '@/types/program';
import { Button } from '@/components/ui';
import { SessionExerciseRow } from '@/components/SessionExerciseRow';
import { ChevronDown, ChevronUp, Plus, Trash2, BookmarkPlus, FolderOpen, Pencil } from 'lucide-react';
import './SessionEditor.css';
import { focusAfterDelete, offerUndo } from '@/components/undo';
import { enterSubmit } from '../lib/imeSubmit';
import { shownName } from '@/i18n/names';

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

interface Props {
  session: SessionTemplate;
  program: Program;
}

export function SessionEditor({ session, program }: Props) {
  const { t } = useTranslation();
  const { updateSession, deleteSession, addSessionExercise, workoutTemplates, saveAsTemplate, applyTemplate, deleteWorkoutTemplate } = useProgramStore();
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const [editingName, setEditingName] = useState(false);

  // v1.22 (limelog#121) — asks first, as deleting a phase does, and keeps a
  // session with workouts logged (retired) so History still names them and
  // one in progress can still be finished.
  async function handleDelete() {
    if (!(await confirm({ message: t('program.deleteSessionConfirm', { name: shownName(session) }), confirmLabel: t('common.delete') }))) return;
    deleteSession(session.id, sessionHasWorkouts(session.id, useLogStore.getState().sessionLogs));
  }
  const [name, setName] = useState(() => shownName(session));

  // Template UI state
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [showLoadTemplate, setShowLoadTemplate] = useState(false);

  const sortedExercises = [...session.exercises].sort((a, b) => a.orderIndex - b.orderIndex);

  function handleNameSave() {
    // v1.24 (limelog#197): a rename makes a starter name the user's own, so it
    // stops following the app's language. Leaving it unchanged is no rename.
    if (name.trim() && name.trim() !== shownName(session)) updateSession(session.id, { name: name.trim(), nameKey: undefined });
    setEditingName(false);
  }

  function handleDayChange(day: DayOfWeek) {
    updateSession(session.id, { dayOfWeek: day });
  }

  function handleAddExercise() {
    const exercises = useProgramStore.getState().exercises;
    if (exercises.length === 0) return;
    addSessionExercise(session.id, {
      exerciseId: exercises[0].id,
      orderIndex: sortedExercises.length,
      targetSets: 3,
      targetReps: '8–10',
    });
  }

  function handleSaveTemplate() {
    if (!templateName.trim()) return;
    saveAsTemplate(templateName.trim(), session);
    setTemplateName('');
    setShowSaveTemplate(false);
  }

  // limelog#355 (LL-2): at once, with a way back.
  function handleDeleteTemplate(tpl: WorkoutTemplate, picker: Element | null) {
    const at = workoutTemplates.findIndex((w) => w.id === tpl.id);
    deleteWorkoutTemplate(tpl.id);
    offerUndo('undo.deleted', { name: tpl.name }, () => useProgramStore.getState().restoreWorkoutTemplate(tpl, at));
    focusAfterDelete(picker, '.session-editor__tpl-load', at, 'button');
  }

  // limelog#355 (LL-1): loading replaces every exercise, so a session that has
  // some is asked about first.
  async function handleApplyTemplate(tpl: WorkoutTemplate) {
    if (sortedExercises.length > 0) {
      const names = { session: shownName(session), template: tpl.name, to: tpl.exercises.length };
      const ok = await confirm({
        title: t('program.loadTemplateTitle', names),
        message: t('program.loadTemplateBody', { ...names, count: sortedExercises.length }),
        confirmLabel: t('program.load'),
      });
      if (!ok) return;
    }
    applyTemplate(session.id, tpl.id);
    setShowLoadTemplate(false);
  }

  return (
    <div className="session-editor">
      {/* v1.22 (limelog#152, #158): the header <button> held the delete button
          and, while renaming, the name input; neither is valid inside a
          <button>. The toggle, the input and the delete are siblings now. */}
      <div className="session-editor__header">
        {editingName ? (
          <div className="session-editor__header-left">
            <input
              className="session-editor__name-input"
              value={name}
              autoFocus
              onChange={(e) => setName(e.target.value)}
              onBlur={handleNameSave}
              {...enterSubmit(handleNameSave)}
            />
            <span className="session-editor__day">{t(`program.days.${DAY_KEYS[session.dayOfWeek]}`)}</span>
          </div>
        ) : (
          <button type="button" className="session-editor__toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            <span className="session-editor__header-left">
              <span
                className="session-editor__name"
                onDoubleClick={(e) => { e.stopPropagation(); setEditingName(true); }}
              >
                {shownName(session)}
              </span>
              <span className="session-editor__day">{t(`program.days.${DAY_KEYS[session.dayOfWeek]}`)}</span>
            </span>
            {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        )}
        {/* v1.22 (limelog#149): renaming was double-tap only, which nobody
            finds on a phone. */}
        {!editingName && (
          <button type="button" className="session-editor__del" onClick={() => setEditingName(true)} aria-label={t('program.renameSession')}>
            <Pencil size={12} />
          </button>
        )}
        <button type="button" className="session-editor__del" onClick={() => void handleDelete()} aria-label={t('common.delete')}>
          <Trash2 size={12} />
        </button>
      </div>

      {open && (
        <div className="session-editor__body">
          <div className="session-editor__days">
            {DAY_KEYS.map((d, i) => (
              <button
                key={d}
                className={`session-editor__day-btn${session.dayOfWeek === i ? ' session-editor__day-btn--active' : ''}`}
                onClick={() => handleDayChange(i as DayOfWeek)}
              >
                {t(`program.days.${d}`)}
              </button>
            ))}
          </div>

          {/* ── Template toolbar ── */}
          <div className="session-editor__template-bar">
            <button
              className="session-editor__tpl-btn"
              onClick={() => { setShowLoadTemplate((v) => !v); setShowSaveTemplate(false); }}
              title={t('program.loadTemplate')}
            >
              <FolderOpen size={13} /> {t('program.loadTemplate')}
            </button>
            <button
              className="session-editor__tpl-btn"
              onClick={() => { setShowSaveTemplate((v) => !v); setShowLoadTemplate(false); setTemplateName(shownName(session)); }}
              title={t('program.saveAsTemplate')}
            >
              <BookmarkPlus size={13} /> {t('program.saveAsTemplate')}
            </button>
          </div>

          {/* ── Save template form ── */}
          {showSaveTemplate && (
            <div className="session-editor__tpl-form">
              <input
                autoFocus
                placeholder={t('program.templateNamePlaceholder')}
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                {...enterSubmit(handleSaveTemplate)}
              />
              <div className="session-editor__tpl-form-actions">
                <Button size="sm" variant="ghost" onClick={() => setShowSaveTemplate(false)}>{t('common.cancel')}</Button>
                <Button size="sm" variant="primary" onClick={handleSaveTemplate} disabled={!templateName.trim()}>{t('common.save')}</Button>
              </div>
            </div>
          )}

          {/* ── Load template picker ── */}
          {showLoadTemplate && (
            <div className="session-editor__tpl-picker">
              {workoutTemplates.length === 0 ? (
                <p className="session-editor__tpl-empty">{t('program.noTemplates')}</p>
              ) : (
                workoutTemplates.map((tpl) => (
                  <div key={tpl.id} className="session-editor__tpl-item">
                    <div className="session-editor__tpl-item-info">
                      <span className="session-editor__tpl-item-name">{tpl.name}</span>
                      <span className="session-editor__tpl-item-meta">{t('program.exercises', { count: tpl.exercises.length })}</span>
                    </div>
                    <div className="session-editor__tpl-item-actions">
                      <button
                        className="session-editor__tpl-load"
                        onClick={() => void handleApplyTemplate(tpl)}
                        title={t('program.loadTemplate')}
                      >
                        {t('program.load')}
                      </button>
                      <button
                        className="session-editor__tpl-del"
                        onClick={(e) => handleDeleteTemplate(tpl, e.currentTarget.closest('.session-editor__tpl-picker'))}
                        title={t('common.delete')}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                ))
              )}
              <Button size="sm" variant="ghost" onClick={() => setShowLoadTemplate(false)}>{t('common.close')}</Button>
            </div>
          )}

          {sortedExercises.map((se) => (
            <SessionExerciseRow key={se.id} sessionExercise={se} sessionId={session.id} program={program} />
          ))}

          <Button size="sm" variant="ghost" className="session-editor__add" onClick={handleAddExercise}>
            <Plus size={13} /> {t('program.addExercise')}
          </Button>
        </div>
      )}
    </div>
  );
}
