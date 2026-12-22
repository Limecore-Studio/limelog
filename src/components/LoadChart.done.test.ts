// @vitest-environment jsdom
// Only sets that were done count in the Load chart.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import i18n, { i18nReady } from '@/i18n';
import { LoadChart } from './LoadChart';
import type { SessionLog } from '@/types/logging';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const log = (day: number, sets: [number, boolean][]) => ({
  id: `l${day}`, loggedAt: `2026-12-0${day}T10:00:00Z`,
  sets: sets.map(([weightKg, completed], i) => ({ id: `${day}-${i}`, exerciseId: 'ex', weightKg, completed })),
}) as unknown as SessionLog;

it('leaves out sets never ticked', async () => {
  await i18nReady;
  await i18n.changeLanguage('en');
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(LoadChart, {
      exerciseId: 'ex', unit: 'kg',
      sessionLogs: [log(1, [[90, true]]), log(2, [[100, true], [500, false]]), log(3, [[700, false]])],
    }));
  });
  const texts = [...host.querySelectorAll('text')].map((n) => n.textContent);
  expect(texts.join(' ')).toContain('100');
  expect(texts.join(' ')).not.toMatch(/500|700|3\/12/);
  await act(async () => root.unmount());
});
