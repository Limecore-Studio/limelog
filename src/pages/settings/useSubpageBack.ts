// limelog#250: a Settings subpage goes back to the list on Android Back and
// on Esc, the way an overlay closes. It sits on the back stack under anything
// it opens, so a sheet, menu or confirm on top takes Back or Esc first. Esc
// is read in the capture phase, before those layers' own listeners run and
// close, so one press never closes the layer and leaves the page as well.
import { useEffect, useRef } from 'react';
import { isTopBack, onBack } from '@/lib/backStack';

export function useSubpageBack(back: () => void): void {
  const ref = useRef(back);
  useEffect(() => {
    ref.current = back;
  });
  useEffect(() => {
    const close = () => ref.current();
    const off = onBack(close);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && isTopBack(close)) {
        e.preventDefault();
        close();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      off();
      document.removeEventListener('keydown', onKey, true);
    };
  }, []);
}
