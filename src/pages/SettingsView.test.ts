// @vitest-environment jsdom
// limelog#355 (LL-9): the list is grouped, and Language has its own row with
// the language's own name.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { setLanguage } from '@/i18n';
import { click } from '@/test/renderWorkout';
import { SettingsView } from './SettingsView';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('groups the rows and opens the language list from its own row', async () => {
  await setLanguage('fi');
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => {
    root.render(createElement(MemoryRouter, null,
      createElement(SettingsView, { onExport: () => {}, onDeleteAccount: () => {}, deleting: false, dataMsg: null })));
  });
  const texts = (sel: string) => [...document.querySelectorAll(sel)].map((e) => e.textContent);
  expect(texts('.set-group__label')).toEqual(['Sinä', 'Harjoittelu', 'Tiedot', 'Lisää']);
  expect(texts('.set-row__label')).toEqual(['Tili', 'Ulkoasu', 'Kieli', 'Harjoittelu', 'Tietosuoja ja tekoäly', 'Omat tietosi', 'Ohjeet ja palaute', 'Tietoja']);
  const language = document.querySelectorAll<HTMLButtonElement>('.set-row--group')[2];
  expect(language.querySelector('.set-row__summary')!.textContent).toBe('Suomi');
  await click(language);
  await vi.waitFor(async () => {
    await act(async () => {});
    expect(document.querySelector('[role="radiogroup"] [aria-checked="true"]')?.textContent).toBe('Suomi');
  });
  await act(async () => root.unmount());
});
