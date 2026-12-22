import { useState, type InputHTMLAttributes } from 'react';
import { cleanNumberText, parseNumberText, stepNumberText } from '@/utils/numberText';

// limelog#344 — every number field, in place of a number-typed input. It takes
// a dot or a comma whatever language the device or the app is in, and shows
// exactly the number that is saved.

type FieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange' | 'min' | 'max' | 'step'> & {
  step: number;
  min?: number;
  max?: number;
  /** Whole numbers only: reps, sets, weeks, seconds. */
  whole?: boolean;
};

/** A field whose text the caller keeps. */
export function NumberTextInput({ value, onText, step, min = 0, max, whole, onKeyDown, ...rest }: FieldProps & {
  value: string;
  onText: (text: string) => void;
}) {
  return (
    <input
      inputMode={whole ? 'numeric' : 'decimal'}
      autoComplete="off"
      {...rest}
      type="text"
      dir="ltr"
      data-number
      value={value}
      onChange={(e) => {
        const text = cleanNumberText(e.target.value, whole);
        if (text !== null) onText(text);
      }}
      onKeyDown={(e) => {
        onKeyDown?.(e);
        const dir = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : null;
        if (dir === null || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        e.preventDefault();
        onText(stepNumberText(value, dir, step, min, max));
      }}
    />
  );
}

/** A field over a stored number. While it has the focus it keeps the user's own
 *  text, so "82," stays as typed. A value outside `min`..`max` counts as empty. */
export function NumberInput({ value, onValue, onBlur, min = 0, max = Infinity, ...rest }: FieldProps & {
  value: number | '' | null | undefined;
  onValue: (value: number | null, text: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <NumberTextInput
      {...rest}
      min={min}
      max={max}
      value={draft ?? String(value ?? '')}
      onBlur={(e) => { setDraft(null); onBlur?.(e); }}
      onText={(text) => {
        setDraft(text);
        const n = parseNumberText(text);
        onValue(n !== null && n >= min && n <= max ? n : null, text);
      }}
    />
  );
}
