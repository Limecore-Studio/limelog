// @vitest-environment jsdom
// limelog#300 — the label says what is added, on a light lift too (2.5 lb).
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import i18n, { i18nReady } from '@/i18n';
import { WeightUpModal } from './WeightUpModal';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const LB = 0.45359237;

it('shows +2.5 lb when 2.5 lb is added', async () => {
  await i18nReady;
  await i18n.changeLanguage('en');
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(WeightUpModal, {
      unit: 'lb', showBay: false, onSkip: () => {}, onClose: () => {}, onConfirm: () => {},
      qualifying: [{
        se: { id: 'se', sessionId: 's', exerciseId: 'ex', orderIndex: 0, targetSets: 3, targetReps: '8' },
        exercise: { id: 'ex', name: 'Cable Curl', equipment: 'cable' } as never,
        sessionId: 's', increment: 2.5 * LB, nextKg: 32.5 * LB,
      }],
    }));
  });
  expect(document.querySelector('.weight-up-modal__item-increment')!.textContent).toBe('+2.5 lb');
  await act(async () => root.unmount());
});
