// B5 overlays: a bottom sheet on the phone (LimeLog is phone-only). Focus
// moves in, Tab stays inside, Esc and the scrim close it, focus returns to
// where it was. The tab bar hides while any form overlay is open.
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useOverlayOpen } from './useOverlayOpen';
import { onBack } from '@/lib/backStack';
import './kit.css';

interface SheetProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Sticky action bar at the bottom (Cancel + one verb). */
  actions?: ReactNode;
  /** LimeLog is phone-only: 'auto' and 'side' are a bottom sheet, 'full' is
   *  a full-height sheet (pickers with search), 'dialog' is centred. */
  variant?: 'auto' | 'sheet' | 'full' | 'dialog' | 'side';
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

export function Sheet({ open, title, onClose, children, actions, variant = 'auto' }: SheetProps) {
  const { t } = useTranslation();
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useOverlayOpen(open);
  // The callback lives in a ref so the effect below runs only when `open`
  // changes. With onClose as a dependency, a parent passing an inline arrow
  // re-ran it on every render: focus went back to the opener and then to the
  // first field, so typing in a sheet lost focus after each key (#234 review).
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const back = document.activeElement as HTMLElement | null;
    const first = panel.current?.querySelector<HTMLElement>('[data-autofocus]') ?? panel.current?.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      // A confirm dialog over the sheet takes Esc itself; close one layer only.
      if (e.key === 'Escape') {
        if (document.querySelector('.cfd-backdrop')) return;
        e.preventDefault();
        closeRef.current();
        return;
      }
      if (e.key !== 'Tab' || !panel.current) return;
      const all = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (all.length === 0) return;
      const [a, z] = [all[0], all[all.length - 1]];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener('keydown', onKey);
    // limelog#239: Android Back closes the sheet, as Esc does.
    const offBack = onBack(() => closeRef.current());
    return () => {
      offBack();
      document.removeEventListener('keydown', onKey);
      back?.focus?.();
    };
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div className={`kit-scrim${variant === 'dialog' ? ' kit-scrim--center' : ''}`} onClick={onClose}>
      <div
        ref={panel}
        className={`kit-sheet${variant === 'full' ? ' kit-sheet--tall' : variant === 'dialog' ? ' kit-sheet--dialog' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="kit-sheet__head">
          <h2 id={titleId} className="kit-sheet__title">{title}</h2>
          <button type="button" className="kit-icon-btn" aria-label={t('common.close')} title={t('common.close')} onClick={onClose}>
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <div className="kit-sheet__body">{children}</div>
        {actions && <div className="kit-actionbar">{actions}</div>}
      </div>
    </div>,
    document.body,
  );
}
