// limelog#355 (LL-8) — the session editor, on the shared form. What is changed
// here is a draft until Save; templates are their own records and are saved or
// deleted at once, as before.
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Trash2 } from 'lucide-react';
import { useProgramStore } from '@/store/programStore';
import { useConfirm } from '@/components/confirmContext';
import type { DayOfWeek, SessionExercise, SessionTemplate, WorkoutTemplate } from '@/types/program';
import { FormSheet } from '@/components/kit/FormSheet';
import { ChipGroup, TextField } from '@/components/kit/Form';
import { SectionHeader } from '@/components/kit/Rows';
import { SessionExerciseRow } from '@/components/SessionExerciseRow';
import { dismissUndo, focusAfterDelete, offerUndo, showMessage, useUndoStore } from '@/components/undo';
import { enterSubmit } from '@/lib/imeSubmit';
import { generateId } from '@/utils/helpers';
import { exerciseLabel, shownName } from '@/i18n/names';
import './SessionEditor.css';

export const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

export function SessionForm({ session, onClose }: { session: SessionTemplate; onClose: () => void }) {
  const { t } = useTranslation();
  const { updateSession, exercises, workoutTemplates, saveAsTemplate, deleteWorkoutTemplate } = useProgramStore();
  const confirm = useConfirm();

  const [start] = useState(() => ({
    name: shownName(session),
    day: session.dayOfWeek,
    rows: [...session.exercises].sort((a, b) => a.orderIndex - b.orderIndex),
  }));
  const [name, setName] = useState(start.name);
  const [day, setDay] = useState<DayOfWeek>(start.day);
  const [rows, setRows] = useState<SessionExercise[]>(start.rows);
  const [tried, setTried] = useState(false);
  const [panel, setPanel] = useState<'load' | 'save' | null>(null);
  const [templateName, setTemplateName] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const loadButton = useRef<HTMLButtonElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);

  // A panel that closes takes the focus with it: give it back to its button.
  const closePanel = () => {
    (panel === 'load' ? loadButton : saveButton).current?.focus();
    setPanel(null);
  };

  // An offer to put a row back into this draft ends with it. A deleted
  // template's offer outlives the form: that delete is already saved.
  useEffect(() => () => { if (useUndoStore.getState().offer?.textKey === 'undo.removed') dismissUndo(); }, []);

  const rowsChanged = JSON.stringify(rows) !== JSON.stringify(start.rows);
  const dirty = name !== start.name || day !== start.day || rowsChanged;
  const noName = tried && !name.trim();

  function handleSubmit() {
    setTried(true);
    if (!name.trim()) return false;
    const updates: Partial<SessionTemplate> = {};
    // v1.24 (limelog#197): a rename makes a starter name the user's own, so it
    // stops following the app's language. Leaving it unchanged is no rename.
    if (name.trim() !== start.name) Object.assign(updates, { name: name.trim(), nameKey: undefined });
    if (day !== start.day) updates.dayOfWeek = day;
    if (rowsChanged) updates.exercises = rows;
    if (Object.keys(updates).length > 0) updateSession(session.id, updates);
    onClose();
    return true;
  }

  function addExercise() {
    const first = exercises.find((e) => !e.archived);
    if (!first) return;
    setRows((now) => [...now, {
      id: generateId(), sessionId: session.id, exerciseId: first.id,
      orderIndex: now.reduce((n, x) => Math.max(n, x.orderIndex + 1), 0), targetSets: 3, targetReps: '8–10',
    }]);
  }

  // limelog#355 (LL-2): at once, with a way back.
  function removeRow(se: SessionExercise, row: Element) {
    const at = rows.findIndex((r) => r.id === se.id);
    const exercise = exercises.find((e) => e.id === se.exerciseId);
    setRows((now) => now.filter((r) => r.id !== se.id));
    offerUndo('undo.removed', { name: exercise ? exerciseLabel(exercise.name) : t('log.unknownExercise') }, () => {
      setRows((now) => (now.some((r) => r.id === se.id) ? now : [...now.slice(0, at), se, ...now.slice(at)]));
    });
    focusAfterDelete(list.current, '.se-row__name-btn', [...list.current!.querySelectorAll('.se-row')].indexOf(row), '.kit-section__action');
  }

  function saveTemplate() {
    if (!templateName.trim()) return;
    saveAsTemplate(templateName.trim(), { ...session, exercises: rows });
    setTemplateName('');
    closePanel();
    showMessage('program.templateSaved');
  }

  // limelog#355 (LL-1): loading replaces every exercise, so a session that has
  // some is asked about first.
  async function loadTemplate(tpl: WorkoutTemplate) {
    if (rows.length > 0) {
      const names = { session: name.trim() || start.name, template: tpl.name, to: tpl.exercises.length };
      const ok = await confirm({
        title: t('program.loadTemplateTitle', names),
        message: t('program.loadTemplateBody', { ...names, count: rows.length }),
        confirmLabel: t('program.load'),
      });
      if (!ok) return;
    }
    setRows(tpl.exercises.map((te) => ({ ...te, id: generateId(), sessionId: session.id })));
    closePanel();
  }

  // limelog#355 (LL-2): at once, with a way back.
  function deleteTemplate(tpl: WorkoutTemplate, picker: Element | null) {
    const at = workoutTemplates.findIndex((w) => w.id === tpl.id);
    deleteWorkoutTemplate(tpl.id);
    offerUndo('undo.deleted', { name: tpl.name }, () => useProgramStore.getState().restoreWorkoutTemplate(tpl, at));
    focusAfterDelete(picker, '.session-editor__tpl-load', at, 'button');
  }

  return (
    <FormSheet title={t('program.editSession')} dirty={dirty} onClose={onClose} onSubmit={handleSubmit} submitLabel={t('common.save')}>
      <TextField
        label={t('library.name')}
        value={name}
        onChange={setName}
        error={noName ? t('program.enterName') : null}
        enterKeyHint="done"
      />
      <ChipGroup
        label={t('program.day')}
        value={String(day)}
        onChange={(v) => setDay(Number(v) as DayOfWeek)}
        options={DAY_KEYS.map((d, i) => ({ value: String(i), label: t(`program.days.${d}`) }))}
      />

      <div ref={list} className="session-form__exercises">
        <SectionHeader label={t('program.exercisesHeading')} addLabel={t('common.add')} onAdd={addExercise} />
        {rows.map((se) => (
          <SessionExerciseRow
            key={se.id}
            sessionExercise={se}
            onChange={(updates) => setRows((now) => now.map((r) => (r.id === se.id ? { ...r, ...updates } : r)))}
            onRemove={(row) => removeRow(se, row)}
          />
        ))}
      </div>

      <div className="session-form__templates">
        <button ref={loadButton} type="button" className="kit-btn kit-btn--outline" aria-expanded={panel === 'load'}
          onClick={() => setPanel(panel === 'load' ? null : 'load')}>
          {t('program.loadTemplate')}
        </button>
        <button ref={saveButton} type="button" className="kit-btn kit-btn--text" aria-expanded={panel === 'save'}
          onClick={() => { setTemplateName(name.trim() || start.name); setPanel(panel === 'save' ? null : 'save'); }}>
          {t('program.saveAsTemplate')}
        </button>
      </div>

      {panel === 'save' && (
        <div className="session-editor__tpl-form">
          <TextField
            label={t('program.templateName')}
            value={templateName}
            onChange={setTemplateName}
            autoFocus
            enterKeyHint="done"
            // Enter saves the template, not the form around it.
            {...enterSubmit((e) => { e.preventDefault(); saveTemplate(); })}
          />
          <div className="session-form__templates">
            <button type="button" className="kit-btn kit-btn--text" onClick={closePanel}>{t('common.cancel')}</button>
            <button type="button" className="kit-btn kit-btn--primary" onClick={saveTemplate} disabled={!templateName.trim()}>{t('common.save')}</button>
          </div>
        </div>
      )}

      {panel === 'load' && (
        <div className="session-editor__tpl-picker">
          {workoutTemplates.length === 0 && <p className="session-editor__tpl-empty">{t('program.noTemplates')}</p>}
          {workoutTemplates.map((tpl) => (
            <div key={tpl.id} className="session-editor__tpl-item">
              <div className="session-editor__tpl-item-info">
                <span className="session-editor__tpl-item-name">{tpl.name}</span>
                <span className="session-editor__tpl-item-meta">{t('program.exercises', { count: tpl.exercises.length })}</span>
              </div>
              <button type="button" className="kit-btn kit-btn--outline session-editor__tpl-load" onClick={() => void loadTemplate(tpl)}>
                {t('program.load')}
              </button>
              <button
                type="button"
                className="kit-icon-btn session-editor__tpl-del"
                aria-label={`${t('common.delete')}: ${tpl.name}`}
                title={t('common.delete')}
                onClick={(e) => deleteTemplate(tpl, e.currentTarget.closest('.session-editor__tpl-picker'))}
              >
                <Trash2 size={18} aria-hidden="true" />
              </button>
            </div>
          ))}
          <button type="button" className="kit-btn kit-btn--text" onClick={closePanel}>{t('common.close')}</button>
        </div>
      )}
    </FormSheet>
  );
}
