// The visible part of the in-app confirm dialog (see ConfirmDialog.tsx for
// why it replaces window.confirm()). Loaded on first open, v1.24 polish (B4):
// centred card, focus starts on Cancel, Esc cancels, Tab stays on the two
// buttons; the provider returns focus to the trigger.
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { onBack } from '@/lib/backStack';
import type { ConfirmOptions } from './confirmContext';
import { haptic } from '@/lib/haptic';
import './ConfirmDialog.css';

export function ConfirmDialogView({ pending, settle }: { pending: ConfirmOptions; settle: (v: boolean) => void }) {
  const { t } = useTranslation();
  // limelog#239: Android Back cancels, as Esc does. Mounted per dialog, so
  // each confirm sits above whatever opened it on the back stack.
  useEffect(() => onBack(() => settle(false)), [settle]);
  // On <body>, like the full-screen form and the kit sheet: inside #root (its
  // own stacking context) no z-index gets above them, and the dialog raised
  // from one was drawn behind it.
  return createPortal(
    <div
      className="cfd-backdrop"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={pending.title ? 'cfd-title' : 'cfd-message'}
      aria-describedby="cfd-message"
      // Dismissing by backdrop is a cancel, matching the native dialog.
      onClick={() => settle(false)}
      // B4: Esc cancels; Tab stays on the two buttons.
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          // Stop here: React has already removed the dialog by the time a
          // document listener runs, so a form or sheet underneath would
          // otherwise take the same Esc and close (or re-ask) too.
          e.stopPropagation();
          settle(false);
          return;
        }
        if (e.key !== 'Tab') return;
        const b = e.currentTarget.querySelectorAll('button');
        const end = e.shiftKey ? b[0] : b[b.length - 1];
        if (document.activeElement === end) {
          e.preventDefault();
          (e.shiftKey ? b[b.length - 1] : b[0]).focus();
        }
      }}
    >
      <div className="cfd-card" onClick={(e) => e.stopPropagation()}>
        {pending.title && <h2 className="cfd-title" id="cfd-title">{pending.title}</h2>}
        <p className="cfd-message" id="cfd-message">{pending.message}</p>
        <div className={`cfd-actions${pending.altLabel ? ' cfd-actions--three' : ''}`}>
          {!pending.notice && (
            // B4: focus starts on Cancel.
            <button className="cfd-btn" onClick={() => settle(false)} autoFocus>
              {pending.cancelLabel ?? t('common.cancel')}
            </button>
          )}
          {pending.altLabel && (
            <button className="cfd-btn" onClick={() => { pending.onAlt?.(); settle(false); }}>
              {pending.altLabel}
            </button>
          )}
          <button
            className={`cfd-btn cfd-btn--${pending.destructive === false ? 'primary' : 'danger'}`}
            onClick={() => {
              // v1.22 (limecore#130): confirming a destructive action.
              if (pending.destructive !== false) haptic.warning();
              settle(true);
            }}
            autoFocus={pending.notice}
          >
            {pending.confirmLabel ?? t('common.confirm')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
