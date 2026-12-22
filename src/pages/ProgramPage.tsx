import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useProgramStore } from '@/store/programStore';
import { Button, Badge, Card, EmptyState } from '@/components/ui';
import { ProgramEditor } from '@/components/ProgramEditor';
import { PhaseList } from '@/components/PhaseList';
import { Plus, Layers } from 'lucide-react';
import './ProgramPage.css';
import { shownName } from '@/i18n/names';
import { shownDesc } from '@/i18n/nameSearch';
import { PageHeader } from '@/components/kit/PageHeader';
import { UndoBar } from '@/components/UndoBar';

export function ProgramPage() {
  const { t } = useTranslation();
  const { programs, activeProgram, createProgram, addPhase, setActiveProgram, deactivateProgram } =
    useProgramStore();
  const [showNew, setShowNew] = useState(false);
  const [viewingProgramId, setViewingProgramId] = useState<string | null>(
    activeProgram?.id ?? null
  );

  const viewingProgram = programs.find((p) => p.id === viewingProgramId) ?? null;

  function handleCreate(name: string, description: string) {
    const p = createProgram({ name, description, status: 'archived' });
    // v1.22 (limelog#149, M part): one default phase, so sessions can be added
    // straight away and phases stay optional until the user wants them.
    addPhase(p.id, { name: t('program.defaultPhaseName'), type: 'accumulation', orderIndex: 0, weekStart: 1, weekEnd: 4 });
    // v1.22 (limelog#150): the first program is the active one, so Today has
    // something to show without a trip to "Set active".
    if (!programs.some((x) => x.status === 'active')) setActiveProgram(p.id);
    setViewingProgramId(p.id);
    setShowNew(false);
  }

  if (viewingProgram) {
    return (
      <>
      <UndoBar />
      {/* v1.24 polish (E6): back in the header; Deactivate lives in ⋯. */}
      <PageHeader
        title={shownName(viewingProgram)}
        back={{ label: t('program.back'), onClick: () => setViewingProgramId(null) }}
        primary={viewingProgram.status !== 'active' ? { label: t('program.setActive'), onClick: () => setActiveProgram(viewingProgram.id) } : undefined}
        more={viewingProgram.status === 'active' ? [{ label: t('program.deactivate'), onSelect: () => deactivateProgram(viewingProgram.id) }] : undefined}
      />
      <div className="program-page">
        {(viewingProgram.status === 'active' || viewingProgram.description) && (
          <div className="program-page__title-row">
            {viewingProgram.status === 'active' && <Badge label={t('program.active')} variant="accent" size="md" />}
            {viewingProgram.description && (
              <p className="program-page__desc">{shownDesc(viewingProgram)}</p>
            )}
          </div>
        )}
        <PhaseList program={viewingProgram} />
      </div>
      </>
    );
  }

  return (
    <>
    <PageHeader
      title={t('program.title')}
      primary={{ label: t('program.new'), icon: <Plus size={18} aria-hidden="true" />, onClick: () => setShowNew(true) }}
    />
    <div className="program-page">

      {showNew && (
        <ProgramEditor onSave={handleCreate} onCancel={() => setShowNew(false)} />
      )}

      {programs.length === 0 && !showNew && (
        <EmptyState
          icon={<Layers size={36} />}
          title={t('program.noProgramsTitle')}
          description={t('program.noProgramsBody')}
          action={<Button variant="primary" onClick={() => setShowNew(true)}>{t('program.createProgram')}</Button>}
        />
      )}

      {programs.map((p) => (
        <Card key={p.id} onClick={() => setViewingProgramId(p.id)} className="program-card">
          <div className="program-card__row">
            <span className="program-card__name">{shownName(p)}</span>
            {p.status === 'active'
              ? <Badge label={t('program.active')} variant="accent" />
              : <Badge label={t('program.archived')} variant="muted" />}
          </div>
          {p.description && <p className="program-card__desc">{shownDesc(p)}</p>}
          <p className="program-card__meta">
            {t('program.phases', { count: p.phases.length })} · {t('program.sessions', { count: p.sessions.filter((s) => !s.retired && !s.oneOff).length })}
          </p>
        </Card>
      ))}
    </div>
    </>
  );
}
