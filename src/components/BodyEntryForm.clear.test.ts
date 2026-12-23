// @vitest-environment jsdom
// limelog#292: a saved measurement can be cleared; an untouched one stays.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import i18n, { i18nReady } from '@/i18n';
import { ConfirmContext } from '@/components/confirmContext';
import { BodyEntryForm } from '@/components/BodyEntryForm';
import { useBodyMetricsStore } from '@/store/bodyMetricsStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => { document.body.innerHTML = ''; localStorage.clear(); });

const setValue = (el: HTMLInputElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });

it('clears the emptied waist and keeps the rest', async () => {
  await i18nReady;
  await i18n.changeLanguage('en');
  const store = useBodyMetricsStore.getState();
  store.updatePrefs({ trackWaist: true, trackChest: true });
  store.addOrUpdate({ date: '2026-12-01', weightKg: 80, waistCm: 180, chestCm: 100, notes: 'first' });

  const root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => {
    root.render(createElement(ConfirmContext.Provider, { value: async () => true },
      createElement(BodyEntryForm, { date: '2026-12-01', onClose: () => {} })));
  });
  const waist = [...document.querySelectorAll('input')].find((i) => i.value === '180')!;
  await setValue(waist, '');
  const save = [...document.querySelectorAll('button')].find((b) => b.textContent === i18n.t('body.saveEntry'))!;
  await act(async () => { save.click(); });

  const row = useBodyMetricsStore.getState().metrics[0];
  expect(row.waistCm).toBeUndefined();
  expect(row).toMatchObject({ weightKg: 80, chestCm: 100, notes: 'first' });
  await act(async () => { root.unmount(); });
});

// 2.0.1: in pounds, a re-save rounded muscle and bone mass through the field.
it('keeps untouched smart-scale values as stored when saving in pounds', async () => {
  await i18nReady;
  await i18n.changeLanguage('en');
  const { useUserStore } = await import('@/store/userStore');
  useUserStore.getState().setUnit('lb');
  useBodyMetricsStore.setState({ metrics: [] });
  const store = useBodyMetricsStore.getState();
  store.updatePrefs({ trackScale: true });
  store.addOrUpdate({ date: '2026-12-03', weightKg: 80, muscleMassKg: 40.2, boneMassKg: 3.1 });
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => {
    root.render(createElement(ConfirmContext.Provider, { value: async () => true },
      createElement(BodyEntryForm, { date: '2026-12-03', onClose: () => {} })));
  });
  const save = [...document.querySelectorAll('button')].find((b) => b.textContent === i18n.t('body.saveEntry'))!;
  await act(async () => { save.click(); });
  expect(useBodyMetricsStore.getState().metrics[0]).toMatchObject({ weightKg: 80, muscleMassKg: 40.2, boneMassKg: 3.1 });
  await act(async () => { root.unmount(); });
  useUserStore.getState().setUnit('kg');
});

describe('the store', () => {
  it('keeps a field left out and clears a null one', () => {
    useBodyMetricsStore.setState({ metrics: [] });
    const { addOrUpdate } = useBodyMetricsStore.getState();
    addOrUpdate({ date: '2026-12-02', weightKg: 80, waistCm: 90, notes: 'x' });
    expect(addOrUpdate({ date: '2026-12-02', weightKg: 81 })).toMatchObject({ waistCm: 90, notes: 'x' });
    const after = addOrUpdate({ date: '2026-12-02', waistCm: null, notes: null });
    expect([after.waistCm, after.notes, after.weightKg]).toEqual([undefined, undefined, 81]);
  });
});
