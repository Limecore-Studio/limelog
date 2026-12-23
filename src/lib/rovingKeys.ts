import type { KeyboardEvent } from 'react';

/** limelog#355 (LL-13): arrow keys, Home and End within a tab list or a radio
 *  group. The one moved to is chosen, as with native radios. Put it on the
 *  container; the chosen item is the only one Tab stops on. */
export function rovingKeys(e: KeyboardEvent<HTMLElement>): void {
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"], [role="radio"]')];
  const at = items.indexOf(e.target as HTMLElement);
  if (at < 0) return;
  const side = document.documentElement.dir === 'rtl' ? -1 : 1;
  const step = { ArrowRight: side, ArrowLeft: -side, ArrowDown: 1, ArrowUp: -1 }[e.key];
  const to = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1
    : step === undefined ? undefined : (at + step + items.length) % items.length;
  if (to === undefined) return;
  e.preventDefault();
  items[to].focus();
  items[to].click();
}
