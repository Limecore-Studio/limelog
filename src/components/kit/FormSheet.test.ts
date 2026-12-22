// @vitest-environment jsdom
// limelog#355 (LL-7): the form is a dialog on a wide screen, so the space
// around it closes it, the same way × does.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { setLanguage } from '@/i18n';
import { ConfirmContext } from '@/components/confirmContext';
import { click } from '@/test/renderWorkout';
import { FormSheet } from './FormSheet';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('closes on a tap outside, asking first after an edit, and not on a tap inside', async () => {
  await setLanguage('en');
  const onClose = vi.fn();
  const confirm = vi.fn(async () => false);
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  const form = (dirty: boolean) => act(async () => {
    root.render(createElement(ConfirmContext.Provider, { value: confirm },
      createElement(FormSheet, { title: 'T', dirty, onClose, onSubmit: () => true, submitLabel: 'Save', children: 'x' })));
  });
  const press = async (el: Element) => {
    await act(async () => { el.dispatchEvent(new Event('pointerdown', { bubbles: true })); });
    await click(el);
  };
  await form(false);
  await press(document.querySelector('.kit-form__fields')!);
  expect(onClose).not.toHaveBeenCalled();
  await press(document.querySelector('.kit-form-scrim')!);
  expect(onClose).toHaveBeenCalledTimes(1);
  await form(true);
  await press(document.querySelector('.kit-form-scrim')!);
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledTimes(1);
  await act(async () => root.unmount());
});
