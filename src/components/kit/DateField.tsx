// B2 date field: leading calendar icon, value from Intl (weekday short, day,
// month short; the year only when it is not this year). Opens a sheet with
// quick chips on top, a month grid with 44 dp day cells, Cancel / Set date.
// Values are local calendar days, 'YYYY-MM-DD'.
import { useId, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatLocale } from '@/utils/numberFormat';
import { localDateKey } from '@/utils/localDate';
import { Field } from './Form';
import { Sheet } from './Sheet';
import './kit.css';

type QuickDay = 'today' | 'yesterday' | 'tomorrow' | 'nextWeek';
const QUICK: QuickDay[] = ['today', 'yesterday', 'tomorrow', 'nextWeek'];

interface DateFieldProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  /** Quick chips (Today, Yesterday, Tomorrow, Next week) within min/max. */
  quick?: boolean;
  /** Latest pickable day, 'YYYY-MM-DD' (Body: today). */
  max?: string;
  min?: string;
  helper?: string;
  error?: string | null;
}

const parse = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const shift = (d: Date, days: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);

export function DateField({ label, value, onChange, quick = true, max, min, helper, error }: DateFieldProps) {
  const { t } = useTranslation();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [month, setMonth] = useState(() => parse(value || localDateKey(new Date())));
  const loc = formatLocale();
  const today = new Date();
  const todayKey = localDateKey(today);
  const shown = value ? parse(value) : null;
  const label_ = shown
    ? shown.toLocaleDateString(loc, { weekday: 'short', day: 'numeric', month: 'short', ...(shown.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) })
    : '';
  const allowed = (k: string) => (!max || k <= max) && (!min || k >= min);

  const quickKey: Record<QuickDay, string> = {
    today: todayKey,
    yesterday: localDateKey(shift(today, -1)),
    tomorrow: localDateKey(shift(today, 1)),
    nextWeek: localDateKey(shift(today, 7)),
  };

  // Week starts Monday except where the locale's convention is Sunday.
  const sundayFirst = /^(en-US|en-CA|pt-BR|hi|ar|zh|id)/.test(loc) || loc === 'en';
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const lead = (first.getDay() - (sundayFirst ? 0 : 1) + 7) % 7;
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells: (Date | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1))];
  const weekdays = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, (sundayFirst ? 7 : 8) + i).toLocaleDateString(loc, { weekday: 'narrow' }));

  const openSheet = () => {
    setDraft(value);
    setMonth(parse(value || todayKey));
    setOpen(true);
  };

  return (
    <Field label={label} helper={helper} error={error} htmlFor={id}>
      <button
        id={id}
        type="button"
        className="kit-input kit-input--picker"
        aria-haspopup="dialog"
        aria-invalid={error ? true : undefined}
        aria-describedby={error || helper ? `${id}-msg` : undefined}
        onClick={openSheet}
      >
        <Calendar size={20} aria-hidden="true" />
        <span className="kit-input__value">{label_}</span>
      </button>
      <Sheet
        open={open}
        title={label}
        onClose={() => setOpen(false)}
        actions={
          <>
            <button type="button" className="kit-btn kit-btn--text" onClick={() => setOpen(false)}>{t('common.cancel')}</button>
            <button type="button" className="kit-btn kit-btn--primary" onClick={() => { onChange(draft); setOpen(false); }}>{t('kit.setDate')}</button>
          </>
        }
      >
        <div className="kit-chips kit-chips--quick">
          {quick && QUICK.filter((q) => allowed(quickKey[q])).map((q) => (
            <button key={q} type="button" className={`kit-chip${draft === quickKey[q] ? ' kit-chip--on' : ''}`} onClick={() => { setDraft(quickKey[q]); setMonth(parse(quickKey[q])); }}>
              {t(`kit.quick.${q}`)}
            </button>
          ))}
        </div>
        <div className="kit-cal">
          <div className="kit-cal__nav">
            <button type="button" className="kit-icon-btn kit-flip" aria-label={t('kit.prevMonth')} title={t('kit.prevMonth')} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>
              <ChevronLeft size={20} aria-hidden="true" />
            </button>
            <span className="kit-cal__month" aria-live="polite">{month.toLocaleDateString(loc, { month: 'long', year: 'numeric' })}</span>
            <button type="button" className="kit-icon-btn kit-flip" aria-label={t('kit.nextMonth')} title={t('kit.nextMonth')} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>
              <ChevronRight size={20} aria-hidden="true" />
            </button>
          </div>
          <div className="kit-cal__grid" role="grid">
            {weekdays.map((w, i) => <span key={`w${i}`} className="kit-cal__wd" aria-hidden="true">{w}</span>)}
            {cells.map((d, i) => {
              if (!d) return <span key={`e${i}`} />;
              const k = localDateKey(d);
              return (
                <button
                  key={k}
                  type="button"
                  className={`kit-cal__day${k === draft ? ' kit-cal__day--on' : ''}${k === todayKey ? ' kit-cal__day--today' : ''}`}
                  aria-pressed={k === draft}
                  aria-label={d.toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                  disabled={!allowed(k)}
                  onClick={() => setDraft(k)}
                >
                  {d.getDate()}
                </button>
              );
            })}
          </div>
        </div>
      </Sheet>
    </Field>
  );
}
