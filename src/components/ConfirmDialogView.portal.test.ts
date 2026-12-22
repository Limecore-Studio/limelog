// @vitest-environment jsdom
// The confirm sits on <body>, beside the full-screen form and the kit sheet:
// inside #root it was drawn behind them.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import { i18nReady } from '@/i18n';
import { ConfirmDialogView } from './ConfirmDialogView';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('is rendered on the body, not where it was raised', async () => {
  await i18nReady;
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(ConfirmDialogView, { pending: { message: 'Discard?' }, settle: () => {} }));
  });
  expect(document.querySelector('.cfd-backdrop')!.parentElement).toBe(document.body);
  expect(host.childElementCount).toBe(0);
  await act(async () => root.unmount());
});
