// @vitest-environment jsdom
// limelog#279: the sentence matches the rounded figures it prints.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import i18n, { i18nReady } from '@/i18n';
import { readiness } from '@/lib/readiness';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/utils/healthConnect', () => ({ healthCapability: async () => ({ available: true }) }));
vi.mock('@/utils/healthRecovery', () => ({
  hasRecoveryPermission: async () => true,
  requestRecoveryPermission: async () => true,
  readRecovery: async () => ({
    today: readiness([419.6], [60, 60, 60, 60, 60, 60.3]), sleepMin: [null, 419.6], days: ['2026-12-20', '2026-12-21'],
  }),
}));

const { ReadinessCard } = await import('./ReadinessCard');

it('does not call 7h 0m short of 7h 0m, or 0 bpm above usual', async () => {
  await i18nReady;
  await i18n.changeLanguage('en');
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => { root.render(createElement(ReadinessCard)); });
  const reasons = [...host.querySelectorAll('li')].map((li) => li.textContent);
  expect(reasons).toEqual(['Slept 7h 0m', 'Resting heart rate 60 bpm, in line with your usual']);
  // limelog#355 (LL-13): the night without data has no bar.
  expect([...host.querySelectorAll('.hc-bars__col')].map((c) => c.querySelectorAll('.hc-bars__fill').length)).toEqual([0, 1]);
  await act(async () => { root.unmount(); });
});
