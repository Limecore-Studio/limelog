import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLogStore } from '@/store/logStore';
import type { JumpCondition } from '@/types/logging';
import { FormSheet } from '@/components/kit/FormSheet';
import { ChipGroup, Field, TextField } from '@/components/kit/Form';
import { NumberTextInput } from '@/components/NumberInput';
import { showMessage } from '@/components/undo';
import { parseNumberText } from '@/utils/numberText';

interface Props {
  onClose: () => void;
}

const CONDITIONS: { value: JumpCondition; labelKey: string }[] = [
  { value: 'fresh',        labelKey: 'jump.condFresh' },
  { value: 'morning',      labelKey: 'jump.condMorning' },
  { value: 'post_session', labelKey: 'jump.condPost' },
];

export function JumpLogModal({ onClose }: Props) {
  const { t } = useTranslation();
  const { logJump } = useLogStore();
  const [heightCm, setHeightCm] = useState('');
  const [condition, setCondition] = useState<JumpCondition>('fresh');
  const [notes, setNotes] = useState('');

  const [tried, setTried] = useState(false);
  const noHeight = tried && (parseNumberText(heightCm) ?? 0) <= 0;

  function handleSave() {
    setTried(true);
    const h = parseNumberText(heightCm);
    if (h === null || h <= 0) return false;
    logJump({
      userId: 'local',
      loggedAt: new Date().toISOString(),
      heightCm: h,
      condition,
      notes: notes.trim() || undefined,
    });
    onClose();
    showMessage('jump.added');
    return true;
  }

  return (
    <FormSheet
      title={t('jump.title')}
      dirty={Boolean(heightCm || notes) || condition !== 'fresh'}
      onClose={onClose}
      onSubmit={handleSave}
      submitLabel={t('common.save')}
    >
      <Field label={t('jump.height')} htmlFor="jump-height" error={noHeight ? t('jump.enterHeight') : null}>
        <NumberTextInput
          id="jump-height"
          className="kit-input"
          step={0.5}
          value={heightCm}
          onText={setHeightCm}
          placeholder={t('jump.heightPh')}
          aria-invalid={noHeight || undefined}
          data-autofocus
        />
      </Field>
      <ChipGroup
        label={t('jump.condition')}
        value={condition}
        onChange={setCondition}
        options={CONDITIONS.map((c) => ({ value: c.value, label: t(c.labelKey) }))}
      />
      <TextField multiline label={t('jump.notes')} value={notes} onChange={setNotes} placeholder={t('jump.notesPh')} />
    </FormSheet>
  );
}
