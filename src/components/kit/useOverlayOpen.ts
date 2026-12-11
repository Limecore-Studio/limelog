// While any form overlay is open the bottom tab bar hides (Shared Patterns,
// form containers). A counter on <body>, so nested overlays keep it hidden.
import { useEffect } from 'react';

export function useOverlayOpen(open: boolean): void {
  useEffect(() => {
    if (!open) return;
    const b = document.body;
    b.dataset.overlays = String(Number(b.dataset.overlays ?? 0) + 1);
    return () => {
      const n = Number(b.dataset.overlays ?? 1) - 1;
      if (n > 0) b.dataset.overlays = String(n);
      else delete b.dataset.overlays;
    };
  }, [open]);
}
