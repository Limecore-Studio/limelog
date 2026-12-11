// In-app replacement for window.confirm().
//
// Ported from nexus-command-center's src/components/ConfirmDialog.tsx (NC-6),
// where the reasoning was worked out: on Android WebView the native dialog is
// the OS dialog, so its buttons come out in the *OS* language rather than the
// app's — someone running LimeLog in Hindi got a translated message with English
// "OK / Cancel". It also renders LTR under dir="rtl", shows the package name as
// its title, and blocks the JS thread. It was the last place the ten-language
// and RTL work visibly leaked.
//
// Two of the six call sites this replaces mattered more than the rest: the
// account-deletion confirmations added with L-8. An irreversible erasure that
// spans all three apps should not be gated behind a dialog titled with the
// package name.
//
// The API is deliberately promise-based and shaped like the thing it replaces,
// so a call site changes from
//     if (!confirm(msg)) return;
// to
//     if (!(await confirm({ message: msg }))) return;
// and nothing else about the surrounding logic moves.
//
// The context, the hook and the option type live in ./confirmContext so this
// module exports only a component — see the note there.

import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmContext, type Confirm, type ConfirmOptions } from './confirmContext';
import { haptic } from '@/lib/haptic';
import './ConfirmDialog.css';

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [pending, setPending] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((v: boolean) => void) | null>(null);
  // v1.24 polish (B4): focus goes back to whatever raised the dialog.
  const trigger = useRef<HTMLElement | null>(null);

  const confirm = useCallback<Confirm>((opts) => {
    trigger.current = document.activeElement as HTMLElement | null;
    setPending(opts);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const settle = useCallback((value: boolean) => {
    resolver.current?.(value);
    resolver.current = null;
    setPending(null);
    trigger.current?.focus?.();
  }, []);

  const value = useMemo(() => confirm, [confirm]);

  return (
    <ConfirmContext.Provider value={value}>
      {children}
      {pending && (
        <div
          className="cfd-backdrop"
          role="dialog"
          aria-modal="true"
          // Dismissing by backdrop is a cancel, matching the native dialog.
          onClick={() => settle(false)}
          // B4: Esc cancels; Tab stays on the two buttons.
          onKeyDown={(e) => {
            if (e.key === 'Escape') settle(false);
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
            {pending.title && <h2 className="cfd-title">{pending.title}</h2>}
            <p className="cfd-message">{pending.message}</p>
            <div className="cfd-actions">
              {!pending.notice && (
                // B4: focus starts on Cancel.
                <button className="cfd-btn" onClick={() => settle(false)} autoFocus>
                  {pending.cancelLabel ?? t('common.cancel')}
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
                {pending.destructive !== false && !pending.notice && <span className="cfd-trash" aria-hidden="true" />}
                {pending.confirmLabel ?? t('common.confirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}
