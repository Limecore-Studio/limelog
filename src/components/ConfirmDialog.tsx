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

import { lazy, Suspense, useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { ConfirmContext, type Confirm, type ConfirmOptions } from './confirmContext';

// v1.24 polish (B4): only the provider is in the startup chunk; the dialog
// itself (markup, keyboard and focus handling, styles) loads on first open.
// Capacitor serves chunks from the device, so the first open is not delayed
// by a network. Owner-approved budget note: scripts/check-bundle-size.mjs.
const ConfirmDialogView = lazy(() => import('./ConfirmDialogView').then((m) => ({ default: m.ConfirmDialogView })));

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((v: boolean) => void) | null>(null);
  // B4: focus goes back to whatever raised the dialog. Read here, at the call,
  // before the lazy view can move focus.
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
        <Suspense fallback={null}>
          <ConfirmDialogView pending={pending} settle={settle} />
        </Suspense>
      )}
    </ConfirmContext.Provider>
  );
}
