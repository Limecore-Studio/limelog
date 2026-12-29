import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useProgramStore } from '@/store/programStore';
import { useLogStore } from '@/store/logStore';
import { useConfirm } from '@/components/confirmContext';
import type { Program, Phase, PhaseType, DayOfWeek } from '@/types/program';
import { Button, Badge } from '@/components/ui';
import { SessionEditor } from '@/components/SessionEditor';
import { NumberInput } from '@/components/NumberInput';
import { ChevronDown, ChevronUp, Plus } from 'lucide-react';
import { MoreMenu } from '@/components/kit/Menu';
import { Sheet } from '@/components/kit/Sheet';
import { TextField } from '@/components/kit/Form';
import { PickerField } from '@/components/kit/PickerField';
import './PhaseList.css';
import { shownName } from '@/i18n/names';

const PHASE_TYPES: PhaseType[] = ['accumulation', 'intensification', 'peaking', 'deload'];
const PHASE_VARIANT: Record<PhaseType, 'muted' | 'warning' | 'accent' | 'info'> = {
  accumulation: 'muted', intensification: 'warning', peaking: 'accent', deload: 'info',
};

interface Props { program: Program; }

export function PhaseList({ program }: Props) {
  const { t } = useTranslation();
  const { addPhase, deletePhase, updatePhase, addSession } = useProgramStore();
  const sessionLogs = useLogStore((s) => s.sessionLogs);
  const confirm = useConfirm();
  const [openPhase, setOpenPhase] = useState<string | null>(program.phases[0]?.id ?? null);
  const [addingPhase, setAddingPhase] = useState(false);
  // v1.24 polish (E6): the phase ⋯ menu's Rename phase.
  const [renaming, setRenaming] = useState<Phase | null>(null);
  const [newName, setNewName] = useState('');
  const [nameErr, setNameErr] = useState<string | null>(null);
  const [phaseForm, setPhaseForm] = useState({ name: '', type: 'accumulation' as PhaseType, weekStart: 1, weekEnd: 4 });

  // v1.18.1 (LimeLog#73 review): asks first, as it now takes the phase's
  // sessions with it, and keeps those with workouts logged so they keep their
  // names in Progress (and an unfinished one can still be resumed).
  async function handleDeletePhase(phaseId: string, name: string) {
    if (!(await confirm({
      title: t('program.deletePhaseTitle'),
      message: t('program.deletePhaseConfirm', { name }),
      confirmLabel: t('program.deletePhase'),
    }))) return;
    const logged = new Set(sessionLogs.map((l) => l.sessionTemplateId).filter((id): id is string => !!id));
    deletePhase(program.id, phaseId, logged);
  }

  function saveRename() {
    if (!renaming) return;
    const name = newName.trim();
    if (!name) { setNameErr(t('program.phaseNameRequired')); return; }
    // A starter phase is named by key; a typed name replaces it.
    if (name !== shownName(renaming)) updatePhase(program.id, renaming.id, { name, nameKey: undefined });
    setRenaming(null);
  }

  function handleAddPhase() {
    if (!phaseForm.name.trim()) return;
    addPhase(program.id, {
      name: phaseForm.name.trim(),
      type: phaseForm.type,
      // After a delete, phases.length can repeat an order already taken, and
      // Next phase could no longer tell which comes next (LimeLog#77 item 1).
      orderIndex: program.phases.reduce((m, ph) => Math.max(m, ph.orderIndex + 1), 0),
      weekStart: phaseForm.weekStart,
      weekEnd: phaseForm.weekEnd,
    });
    setAddingPhase(false);
    setPhaseForm({ name: '', type: 'accumulation', weekStart: 1, weekEnd: 4 });
  }

  const phaseSessions = (phaseId: string) =>
    program.sessions.filter((s) => s.phaseId === phaseId && !s.retired && !s.oneOff).sort((a, b) => a.orderIndex - b.orderIndex);

  return (
    <div className="phase-list">
      <Sheet
        open={renaming !== null}
        variant="dialog"
        title={t('program.renamePhase')}
        onClose={() => setRenaming(null)}
        actions={
          <>
            <button type="button" className="kit-btn kit-btn--text" onClick={() => setRenaming(null)}>{t('common.cancel')}</button>
            <button type="button" className="kit-btn kit-btn--primary" onClick={saveRename}>{t('common.save')}</button>
          </>
        }
      >
        <form noValidate onSubmit={(e) => { e.preventDefault(); saveRename(); }}>
          <TextField label={t('program.phaseName')} value={newName} onChange={(v) => { setNewName(v); setNameErr(null); }} error={nameErr} enterKeyHint="done" data-autofocus="" />
        </form>
      </Sheet>
      {program.phases.map((phase) => (
        <div key={phase.id} className="phase-list__item">
          {/* v1.22 (limelog#152, #158): the delete sat inside the header
              <button> (a button nested in a button). The toggle and the delete
              are siblings now. */}
          <div className="phase-list__header">
            <button
              type="button"
              className="phase-list__toggle"
              aria-expanded={openPhase === phase.id}
              onClick={() => setOpenPhase(openPhase === phase.id ? null : phase.id)}
            >
              <span className="phase-list__header-left">
                <Badge label={t(`program.phaseType.${phase.type}`)} variant={PHASE_VARIANT[phase.type]} />
                <span className="phase-list__name">{shownName(phase)}</span>
              </span>
              <span className="phase-list__header-right">
                <span className="phase-list__weeks">{t('program.weekRange', { start: phase.weekStart, end: phase.weekEnd })}</span>
                {openPhase === phase.id ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </span>
            </button>
            {/* v1.24 polish (E6): the trash icon became this menu; delete
                asks first. */}
            <MoreMenu
              label={t('program.phaseActions', { name: shownName(phase) })}
              items={[
                { label: t('program.renamePhase'), onSelect: () => { setRenaming(phase); setNewName(shownName(phase)); setNameErr(null); } },
                { label: t('program.deletePhaseDots'), danger: true, onSelect: () => void handleDeletePhase(phase.id, shownName(phase)) },
              ]}
            />
          </div>

          {openPhase === phase.id && (
            <div className="phase-list__body">
              {phaseSessions(phase.id).map((session) => (
                <SessionEditor key={session.id} session={session} />
              ))}
              <Button size="sm" variant="ghost" onClick={() => addSession({
                phaseId: phase.id,
                name: t('program.newSession'),
                // v1.22 (limelog#149): today, not Monday whatever today is,
                // so a new session can be started straight away.
                dayOfWeek: new Date().getDay() as DayOfWeek,
                orderIndex: phaseSessions(phase.id).length,
              })}>
                <Plus size={13} /> {t('program.addSession')}
              </Button>
            </div>
          )}
        </div>
      ))}

      {addingPhase ? (
        <div className="phase-form">
          <TextField label={t('program.phaseName')} value={phaseForm.name}
            onChange={(name) => setPhaseForm((f) => ({ ...f, name }))} autoFocus />
          <PickerField label={t('cardio.type')} value={phaseForm.type}
            options={PHASE_TYPES.map((pt) => ({ value: pt, label: t(`program.phaseType.${pt}`) }))}
            onChange={(type) => setPhaseForm((f) => ({ ...f, type }))} />
          <div className="phase-form__weeks">
            <label>{t('program.weekStart')}<NumberInput whole min={1} step={1} value={phaseForm.weekStart}
              onValue={(n) => setPhaseForm((f) => ({ ...f, weekStart: n ?? 0 }))} /></label>
            <label>{t('program.weekEnd')}<NumberInput whole min={1} step={1} value={phaseForm.weekEnd}
              onValue={(n) => setPhaseForm((f) => ({ ...f, weekEnd: n ?? 0 }))} /></label>
          </div>
          <div className="phase-form__actions">
            <Button size="sm" variant="ghost" onClick={() => setAddingPhase(false)}>{t('common.cancel')}</Button>
            <Button size="sm" variant="primary" onClick={handleAddPhase} disabled={!phaseForm.name.trim()}>{t('program.addPhase')}</Button>
          </div>
        </div>
      ) : (
        <Button variant="secondary" size="sm" onClick={() => setAddingPhase(true)}>
          <Plus size={14} /> {t('program.addPhase')}
        </Button>
      )}
    </div>
  );
}
