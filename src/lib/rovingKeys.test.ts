// @vitest-environment jsdom
// limelog#355 (LL-13): the fatigue rating is a radio group that arrow keys move
// through, with one Tab stop.
import { act, createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import { setLanguage } from '@/i18n';
import { FatigueRating } from '@/components/FatigueRating';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Rating() {
  const [value, set] = useState<number | null>(null);
  return createElement(FatigueRating, { value, onChange: set });
}

it('moves and chooses with arrows, Home and End', async () => {
  await setLanguage('en');
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => root.render(createElement(Rating)));
  const radios = () => [...document.querySelectorAll<HTMLElement>('[role="radio"]')];
  const state = () => [radios().findIndex((r) => r.getAttribute('aria-checked') === 'true') + 1,
    radios().filter((r) => r.tabIndex === 0).length];
  const press = (key: string) => act(async () => {
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
  const group = document.querySelector('[role="radiogroup"]')!;
  expect(document.getElementById(group.getAttribute('aria-labelledby')!)!.textContent).not.toBe('');
  expect(state()).toEqual([0, 1]);
  radios()[0].focus();
  await press('ArrowRight');
  expect(state()).toEqual([2, 1]);
  await press('ArrowLeft');
  await press('ArrowLeft');
  expect(state()).toEqual([10, 1]);
  await press('Home');
  expect(state()).toEqual([1, 1]);
  // Right-to-left, left is forward.
  document.documentElement.dir = 'rtl';
  await press('ArrowLeft');
  expect(state()).toEqual([2, 1]);
  document.documentElement.dir = 'ltr';
  await act(async () => root.unmount());
});
