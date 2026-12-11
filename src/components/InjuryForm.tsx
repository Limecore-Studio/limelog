// v1.24 polish (limelog#231): the injury-restriction form on the form kit.
// Full screen with the bottom action bar: NAME · SEVERITY · RESTRICTED
// PATTERNS · RESTRICTED EXERCISES (a searchable sheet) · Save restriction.
// Edit mode (tap a restriction) adds Delete restriction at the end.
// Severity keeps its stored values: Mild = monitor, Moderate = modify,
// Severe = avoid.
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronDown, Search } from 'lucide-react';
import { useUserStore } from '@/store/userStore';
import { updateRestriction } from '@/store/restrictionEdit';
import { useProgramStore } from '@/store/programStore';
import type { MovementPattern, InjurySeverity } from '@/types';
import type { InjuryRestriction } from '@/types/user';
import { FormSheet } from '@/components/kit/FormSheet';
import { ChipGroup, Field, TextField } from '@/components/kit/Form';
import { Sheet } from '@/components/kit/Sheet';
import { exerciseLabel } from '@/i18n/names';

const ALL_PATTERNS: MovementPattern[] = ['push', 'pull', 'hinge', 'squat', 'carry', 'jump', 'accessory', 'core'];
const SEVERITIES: InjurySeverity[] = ['monitor', 'modify', 'avoid'];

interface Props {
  onClose: () => void;
  /** Edit an existing restriction instead of adding one. */
  editing?: InjuryRestriction;
}

export function InjuryForm({ onClose, editing }: Props) {
  const { t } = useTranslation();
  const { addRestriction, removeRestriction } = useUserStore();
  // v1.22 (limelog#122): archived exercises are not offered.
  const stored = useProgramStore((s) => s.exercises);
  const exercises = useMemo(() => stored.filter((e) => !e.archived), [stored]);
  const [label, setLabel] = useState(editing?.label ?? '');
  const [severity, setSeverity] = useState<InjurySeverity>(editing?.severity ?? 'modify');
  const [patterns, setPatterns] = useState<MovementPattern[]>(editing?.restrictedPatterns ?? []);
  const [exIds, setExIds] = useState<string[]>(editing?.restrictedExerciseIds ?? []);
  const [tried, setTried] = useState(false);
  const [touched, setTouched] = useState(false);
  const [picking, setPicking] = useState(false);
  const [q, setQ] = useState('');

  const dirty =
    label !== (editing?.label ?? '') ||
    severity !== (editing?.severity ?? 'modify') ||
    patterns.join() !== (editing?.restrictedPatterns ?? []).join() ||
    exIds.join() !== (editing?.restrictedExerciseIds ?? []).join();
  const nameError = (tried || touched) && !label.trim() ? t('injury.nameRequired') : null;

  const picked = exercises.filter((e) => exIds.includes(e.id));
  const shown = q.trim()
    ? exercises.filter((e) => exerciseLabel(e.name).toLowerCase().includes(q.trim().toLowerCase()))
    : exercises;

  function submit() {
    setTried(true);
    if (!label.trim()) return false;
    const r = { label: label.trim(), severity, restrictedPatterns: patterns, restrictedExerciseIds: exIds };
    if (editing) updateRestriction(editing.id, r);
    else addRestriction({ ...r, active: true });
    onClose();
    return true;
  }

  return (
    <FormSheet
      title={t(editing ? 'injury.editRestriction' : 'injury.newRestriction')}
      dirty={dirty}
      onClose={onClose}
      onSubmit={submit}
      submitLabel={t('injury.saveRestriction')}
      discardText={t('injury.discardBody')}
      deleteLabel={editing ? t('injury.deleteRestriction') : undefined}
      onDelete={
        editing
          ? () => {
              removeRestriction(editing.id);
              onClose();
            }
          : undefined
      }
    >
      <TextField
        label={t('injury.name')}
        value={label}
        onChange={setLabel}
        onBlur={() => setTouched(true)}
        placeholder={t('injury.labelPlaceholder')}
        error={nameError}
        autoComplete="off"
      />
      <ChipGroup
        label={t('injury.severity')}
        options={SEVERITIES.map((s) => ({ value: s, label: t(`profile.severity.${s}`) }))}
        value={severity}
        onChange={setSeverity}
      />
      <ChipGroup
        multi
        label={t('injury.restrictPatterns')}
        helper={t('injury.patternsHelp')}
        options={ALL_PATTERNS.map((p) => ({ value: p, label: t(`library.pattern.${p}`, { defaultValue: p }) }))}
        value={patterns}
        onChange={setPatterns}
      />
      {exercises.length > 0 && (
        <Field label={t('injury.restrictExercises')} helper={t('injury.exercisesHelp')}>
          <button type="button" className={`kit-input kit-input--picker${picked.length ? '' : ' kit-input--empty'}`} aria-haspopup="dialog" onClick={() => setPicking(true)}>
            <span className="kit-input__value">
              {picked.length ? picked.map((e) => exerciseLabel(e.name)).join(', ') : t('injury.noExercises')}
            </span>
            <ChevronDown size={20} aria-hidden="true" className="kit-input__chev" />
          </button>
        </Field>
      )}
      <Sheet
        open={picking}
        title={t('injury.restrictExercises')}
        variant="full"
        onClose={() => {
          setPicking(false);
          setQ('');
        }}
      >
        <div className="kit-search">
          <Search size={18} aria-hidden="true" />
          <input
            data-autofocus
            type="search"
            className="kit-search__input"
            value={q}
            placeholder={t('library.searchPlaceholder')}
            aria-label={t('library.searchAria')}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <div role="group" aria-label={t('injury.restrictExercises')} className="kit-options">
          {shown.map((e) => {
            const on = exIds.includes(e.id);
            return (
              <button
                key={e.id}
                type="button"
                role="checkbox"
                aria-checked={on}
                className={`kit-option${on ? ' kit-option--on' : ''}`}
                onClick={() => setExIds((prev) => (on ? prev.filter((x) => x !== e.id) : [...prev, e.id]))}
              >
                <span className="kit-option__label">{exerciseLabel(e.name)}</span>
                {on && <Check size={18} aria-hidden="true" />}
              </button>
            );
          })}
          {shown.length === 0 && <p className="kit-options__none">{t('kit.noMatch', { query: q })}</p>}
        </div>
      </Sheet>
    </FormSheet>
  );
}
