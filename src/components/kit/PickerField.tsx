// B2 picker field: replaces a native <select>. Looks like a text field with a
// chevron; opens a sheet. More than 10 options puts a search field at the top
// (it gets focus); the list opens scrolled to the selected option.
import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Field } from './Form';
import { Sheet } from './Sheet';
import type { Option } from './types';
import './kit.css';

interface PickerFieldProps<V extends string> {
  label: string;
  value: V | null;
  options: Option<V>[];
  onChange: (v: V) => void;
  /** Shown when nothing is picked ("All equipment"). */
  placeholder?: string;
  helper?: string;
  error?: string | null;
  /** Sheet title; defaults to the label. */
  sheetTitle?: string;
}

export function PickerField<V extends string>({ label, value, options, onChange, placeholder, helper, error, sheetTitle }: PickerFieldProps<V>) {
  const { t } = useTranslation();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const picked = options.find((o) => o.value === value);
  const searchable = options.length > 10;
  const shown = q ? options.filter((o) => o.label.toLowerCase().includes(q.trim().toLowerCase())) : options;

  useEffect(() => {
    if (open) list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'center' });
  }, [open]);

  const close = () => {
    setOpen(false);
    setQ('');
  };

  return (
    <Field label={label} helper={helper} error={error} htmlFor={id}>
      <button
        id={id}
        type="button"
        className={`kit-input kit-input--picker${picked ? '' : ' kit-input--empty'}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || helper ? `${id}-msg` : undefined}
        onClick={() => setOpen(true)}
      >
        {picked?.mark}
        <span className="kit-input__value">{picked?.label ?? placeholder ?? ''}</span>
        <ChevronDown size={20} aria-hidden="true" className="kit-input__chev" />
      </button>
      <Sheet open={open} title={sheetTitle ?? label} onClose={close} variant={searchable ? 'full' : 'auto'}>
        {searchable && (
          <div className="kit-search">
            <Search size={18} aria-hidden="true" />
            <input
              data-autofocus
              type="search"
              className="kit-search__input"
              value={q}
              placeholder={t('kit.searchOptions', { count: options.length })}
              aria-label={t('kit.searchOptions', { count: options.length })}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
        )}
        <div ref={list} role="listbox" aria-label={label} className="kit-options">
          {shown.map((o) => {
            const on = o.value === value;
            return (
              <button
                key={o.value}
                type="button"
                role="option"
                aria-selected={on}
                data-autofocus={!searchable && on ? true : undefined}
                className={`kit-option${on ? ' kit-option--on' : ''}`}
                onClick={() => {
                  onChange(o.value);
                  close();
                }}
              >
                {o.mark}
                <span className="kit-option__label">{o.label}</span>
                {on && <Check size={18} aria-hidden="true" />}
              </button>
            );
          })}
          {shown.length === 0 && <p className="kit-options__none">{t('kit.noMatch', { query: q })}</p>}
        </div>
      </Sheet>
    </Field>
  );
}
