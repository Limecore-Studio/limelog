// B2 form kit: label always above, helper below, error on blur and on
// submit (2 px --danger border + icon + message; the label stays quiet).
// Focus is a 2 px --focus border, never red.
import { useId, useRef, type ReactNode, type InputHTMLAttributes } from 'react';
import { AlertCircle, Check, Minus, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Option } from './types';
import './kit.css';

interface FieldProps {
  label: string;
  helper?: ReactNode;
  error?: string | null;
  /** id of the control, so the label points at it. */
  htmlFor?: string;
  children: ReactNode;
  /** For groups (chips, segmented): the label names the group instead. */
  labelId?: string;
}

export function Field({ label, helper, error, htmlFor, labelId, children }: FieldProps) {
  return (
    <div className={`kit-field${error ? ' kit-field--error' : ''}`}>
      {htmlFor ? (
        <label className="kit-field__label" htmlFor={htmlFor} id={labelId}>{label}</label>
      ) : (
        <span className="kit-field__label" id={labelId}>{label}</span>
      )}
      {children}
      {error ? (
        <p className="kit-field__error" id={htmlFor ? `${htmlFor}-msg` : undefined} role="alert">
          <AlertCircle size={16} aria-hidden="true" />
          {error}
        </p>
      ) : (
        helper && <p className="kit-field__helper" id={htmlFor ? `${htmlFor}-msg` : undefined}>{helper}</p>
      )}
    </div>
  );
}

type TextFieldProps = {
  label: string;
  value: string;
  onChange: (v: string) => void;
  helper?: ReactNode;
  error?: string | null;
  multiline?: boolean;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>;

export function TextField({ label, value, onChange, helper, error, multiline, id, ...rest }: TextFieldProps) {
  const auto = useId();
  const fid = id ?? auto;
  const common = {
    id: fid,
    className: 'kit-input',
    value,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error || helper ? `${fid}-msg` : undefined,
  };
  return (
    <Field label={label} helper={helper} error={error} htmlFor={fid}>
      {multiline ? (
        <textarea {...common} rows={3} placeholder={rest.placeholder} onBlur={rest.onBlur as never} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input {...common} {...rest} onChange={(e) => onChange(e.target.value)} />
      )}
    </Field>
  );
}

interface SwitchProps {
  label: string;
  description?: ReactNode;
  checked: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
}

/** A settings or form row with a switch at the end. The whole row toggles. */
export function Switch({ label, description, checked, onChange, disabled }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      className="kit-switch-row"
      onClick={() => onChange(!checked)}
    >
      <span className="kit-switch-row__text">
        <span className="kit-switch-row__label">{label}</span>
        {description && <span className="kit-switch-row__desc">{description}</span>}
      </span>
      <span className={`kit-switch${checked ? ' kit-switch--on' : ''}`} aria-hidden="true">
        <span className="kit-switch__thumb" />
      </span>
    </button>
  );
}

interface StepperProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  helper?: ReactNode;
  /** Shown as helper text when a bound is reached. */
  atMin?: string;
  atMax?: string;
  format?: (v: number) => string;
}

/** Small integers with a known range. 48 × 48 buttons; holding one repeats. */
export function Stepper({ label, value, min, max, step = 1, onChange, helper, atMin, atMax, format }: StepperProps) {
  const { t } = useTranslation();
  const labelId = useId();
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const live = useRef(value);
  live.current = value;
  const stop = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };
  const bump = (dir: 1 | -1) => {
    const next = Math.min(max, Math.max(min, live.current + dir * step));
    if (next !== live.current) {
      live.current = next;
      onChange(next);
    }
  };
  const hold = (dir: 1 | -1) => {
    bump(dir);
    stop();
    const start = setTimeout(() => { timer.current = setInterval(() => bump(dir), 90); }, 400);
    timer.current = start as unknown as ReturnType<typeof setInterval>;
  };
  const bound = value <= min ? atMin : value >= max ? atMax : undefined;
  return (
    <Field label={label} labelId={labelId} helper={bound ?? helper}>
      <div className="kit-stepper" role="group" aria-labelledby={labelId}>
        <button
          type="button"
          className="kit-stepper__btn"
          aria-label={t('kit.decrease')}
          disabled={value <= min}
          onPointerDown={() => hold(-1)}
          onPointerUp={stop}
          onPointerLeave={stop}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), bump(-1))}
        >
          <Minus size={20} aria-hidden="true" />
        </button>
        <output className="kit-stepper__value" aria-live="polite">{format ? format(value) : value}</output>
        <button
          type="button"
          className="kit-stepper__btn"
          aria-label={t('kit.increase')}
          disabled={value >= max}
          onPointerDown={() => hold(1)}
          onPointerUp={stop}
          onPointerLeave={stop}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), bump(1))}
        >
          <Plus size={20} aria-hidden="true" />
        </button>
      </div>
    </Field>
  );
}

interface ChipGroupProps<V extends string> {
  label: string;
  options: Option<V>[];
  helper?: ReactNode;
  error?: string | null;
}

/** Single choice: pills; selected = accent fill + check (shape, not colour alone). */
export function ChipGroup<V extends string>({ label, options, value, onChange, helper, error }: ChipGroupProps<V> & { value: V | null; onChange: (v: V) => void }) {
  const labelId = useId();
  return (
    <Field label={label} labelId={labelId} helper={helper} error={error}>
      <div className="kit-chips" role="radiogroup" aria-labelledby={labelId}>
        {options.map((o) => {
          const on = o.value === value;
          return (
            <button key={o.value} type="button" role="radio" aria-checked={on} className={`kit-chip${on ? ' kit-chip--on' : ''}`} onClick={() => onChange(o.value)}>
              {on && <Check size={16} aria-hidden="true" />}
              {o.label}
            </button>
          );
        })}
      </div>
    </Field>
  );
}

/** Multi-select: square chips; selected = surface-2 fill, ink border, check. */
export function MultiChipGroup<V extends string>({ label, options, value, onChange, helper, error }: ChipGroupProps<V> & { value: V[]; onChange: (v: V[]) => void }) {
  const labelId = useId();
  return (
    <Field label={label} labelId={labelId} helper={helper} error={error}>
      <div className="kit-chips" role="group" aria-labelledby={labelId}>
        {options.map((o) => {
          const on = value.includes(o.value);
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={on}
              className={`kit-chip kit-chip--multi${on ? ' kit-chip--on' : ''}`}
              onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
            >
              {on && <Check size={16} aria-hidden="true" />}
              {o.label}
            </button>
          );
        })}
      </div>
    </Field>
  );
}

/** Only for 2–3 modes that change the rest of the form. Labels wrap. */
export function Segmented<V extends string>({ label, options, value, onChange }: { label: string; options: Option<V>[]; value: V; onChange: (v: V) => void }) {
  const labelId = useId();
  return (
    <Field label={label} labelId={labelId}>
      <div className="kit-seg" role="radiogroup" aria-labelledby={labelId}>
        {options.map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={o.value === value} className={`kit-seg__opt${o.value === value ? ' kit-seg__opt--on' : ''}`} onClick={() => onChange(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </Field>
  );
}
