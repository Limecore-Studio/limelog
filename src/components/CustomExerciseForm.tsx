// v1.24 polish (limelog#231): the custom-exercise form on the form kit.
// NAME · Both sides at once · PRIMARY MUSCLE · MOVEMENT PATTERN · EQUIPMENT ·
// Create exercise. The three pickers keep "Type my own…" (A7): picking it
// shows a text field, and what is typed is stored as typed.
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useProgramStore } from '@/store/programStore';
import { useLogStore } from '@/store/logStore';
import { exerciseInUse } from '@/lib/exerciseRefs';
import { BUILTIN_EXERCISES } from '@/data/builtinExercises';
import type { Exercise } from '@/types/program';
import { FormSheet } from '@/components/kit/FormSheet';
import { PickerField } from '@/components/kit/PickerField';
import { Switch, TextField } from '@/components/kit/Form';
import { muscleLabel } from '@/i18n/nameSearch';
import { exerciseLabel } from '@/i18n/names';

const PATTERNS = ['push', 'pull', 'hinge', 'squat', 'carry', 'jump', 'core', 'accessory'];
const EQUIPMENT = ['barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'band', 'kettlebell', 'other'];
const MUSCLES = [...new Set(BUILTIN_EXERCISES.map((e) => e.primaryMuscle))];
// Sentinel for "Type my own…"; never stored.
const OWN = '__own__';

interface Props {
  onClose: () => void;
  editing?: Exercise;
}

/** One picker with a "Type my own…" option and its text field. */
function OwnPicker({ label, value, known, labelOf, onChange, error, ownPlaceholder }: {
  label: string;
  value: string;
  known: string[];
  labelOf: (v: string) => string;
  onChange: (v: string) => void;
  error?: string | null;
  ownPlaceholder: string;
}) {
  const { t } = useTranslation();
  const [own, setOwn] = useState(!!value && !known.includes(value));
  const options = [...known.map((v) => ({ value: v, label: labelOf(v) })), { value: OWN, label: t('library.customOption') }];
  return (
    <>
      <PickerField
        label={label}
        value={own ? OWN : value || null}
        options={options}
        placeholder={t('library.pick')}
        error={own ? null : error}
        onChange={(v) => {
          setOwn(v === OWN);
          onChange(v === OWN ? '' : v);
        }}
      />
      {own && <TextField label={label} value={value} onChange={onChange} placeholder={ownPlaceholder} error={error} autoComplete="off" />}
    </>
  );
}

export function CustomExerciseForm({ onClose, editing }: Props) {
  const { t } = useTranslation();
  const { addExercise, updateExercise, deleteExercise } = useProgramStore();
  const start = useMemo(
    () => ({
      name: editing?.name ?? '',
      primaryMuscle: editing?.primaryMuscle ?? '',
      movementPattern: editing?.movementPattern ?? 'squat',
      equipment: editing?.equipment ?? 'dumbbell',
      isBilateral: editing?.isBilateral ?? true,
    }),
    [editing],
  );
  const [f, setF] = useState(start);
  const [tried, setTried] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const dirty = (Object.keys(f) as (keyof typeof f)[]).some((k) => f[k] !== start[k]);
  const { programs, workoutTemplates } = useProgramStore.getState();
  const inUse = editing ? exerciseInUse(editing.id, programs, useLogStore.getState().sessionLogs, workoutTemplates) : false;

  const errors = {
    name: tried && !f.name.trim() ? t('library.nameRequired') : null,
    muscle: tried && !f.primaryMuscle.trim() ? t('library.muscleRequired') : null,
  };

  function submit() {
    setTried(true);
    if (!f.name.trim() || !f.primaryMuscle.trim()) return false;
    // A blank free-text pattern/equipment falls back to the built-in catch-all.
    const ex = {
      name: f.name.trim(),
      primaryMuscle: f.primaryMuscle.trim(),
      movementPattern: f.movementPattern.trim() || 'accessory',
      equipment: f.equipment.trim() || 'other',
      isBilateral: f.isBilateral,
    };
    if (editing) updateExercise(editing.id, ex);
    else addExercise(ex);
    onClose();
    return true;
  }

  return (
    <FormSheet
      title={t(editing ? 'library.editCustom' : 'library.newCustom')}
      dirty={dirty}
      onClose={onClose}
      onSubmit={submit}
      submitLabel={t(editing ? 'library.saveExercise' : 'library.createExercise')}
      discardText={t('library.discardBody')}
      deleteLabel={editing ? t('library.deleteExercise') : undefined}
      deleteText={editing ? t(inUse ? 'library.deleteInUseBody' : 'library.deleteBody', { name: exerciseLabel(editing.name) }) : undefined}
      onDelete={
        editing
          ? () => {
              deleteExercise(editing.id, inUse);
              onClose();
            }
          : undefined
      }
    >
      <TextField label={t('library.name')} value={f.name} onChange={(v) => set('name', v)} error={errors.name} autoComplete="off" />
      <Switch label={t('library.bothSides')} checked={f.isBilateral} onChange={(v) => set('isBilateral', v)} />
      <OwnPicker
        label={t('library.primaryMuscle')}
        value={f.primaryMuscle}
        known={MUSCLES}
        labelOf={muscleLabel}
        onChange={(v) => set('primaryMuscle', v)}
        error={errors.muscle}
        ownPlaceholder={t('library.customMusclePlaceholder')}
      />
      <OwnPicker
        label={t('library.movementPattern')}
        value={f.movementPattern}
        known={PATTERNS}
        labelOf={(p) => t(`library.pattern.${p}`, { defaultValue: p })}
        onChange={(v) => set('movementPattern', v)}
        ownPlaceholder={t('library.customPatternPlaceholder')}
      />
      <OwnPicker
        label={t('library.equipment')}
        value={f.equipment}
        known={EQUIPMENT}
        labelOf={(e) => t(`library.equip.${e}`, { defaultValue: e })}
        onChange={(v) => set('equipment', v)}
        ownPlaceholder={t('library.customEquipPlaceholder')}
      />
    </FormSheet>
  );
}
