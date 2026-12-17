// The Settings row patterns (limelog#230), shared by the list and its
// subpages (limelog#250): a group card, a one-line row that opens something,
// and a switch with its details behind ⓘ.
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight, ExternalLink, Info, Trash2 } from 'lucide-react';
import { Sheet } from '@/components/kit/Sheet';
import { Switch } from '@/components/kit/Form';

/** A group: optional caps label, then its rows on one card. */
export function Group({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <section className="set-group" aria-label={label}>
      {label && <h2 className="set-group__label">{label}</h2>}
      <div className="set-group__card">{children}</div>
    </section>
  );
}

/** A one-line row that opens something: label, current value, chevron. */
export function NavRow({ label, value, onClick, danger, external }: { label: string; value?: string; onClick: () => void; danger?: boolean; external?: boolean }) {
  return (
    <button type="button" className={`set-row${danger ? ' set-row--danger' : ''}`} onClick={onClick}>
      {danger && <Trash2 size={18} aria-hidden="true" />}
      <span className="set-row__label">{label}</span>
      {value && <span className="set-row__value">{value}</span>}
      {external ? <ExternalLink size={18} aria-hidden="true" /> : !danger && <ChevronRight size={18} aria-hidden="true" className="set-row__chev" />}
    </button>
  );
}

/** A switch row with its details behind ⓘ. */
export function InfoSwitch({ label, helper, info, checked, onChange, disabled }: { label: string; helper?: ReactNode; info: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <div className="set-switch">
      <Switch label={label} helper={helper} checked={checked} onChange={onChange} disabled={disabled} />
      <button type="button" className="kit-icon-btn" aria-label={t('settings.moreInfo', { label })} title={t('settings.moreInfo', { label })} onClick={() => setOpen(true)}>
        <Info size={20} aria-hidden="true" />
      </button>
      <Sheet open={open} title={label} onClose={() => setOpen(false)}>
        <div className="set-info">{info}</div>
      </Sheet>
    </div>
  );
}
