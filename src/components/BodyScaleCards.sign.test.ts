// @vitest-environment jsdom
// limelog#283: a change that prints as zero has no sign.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import i18n, { i18nReady } from '@/i18n';
import { MeasurementTrendsCard } from '@/components/BodyScaleCards';
import { useBodyMetricsStore } from '@/store/bodyMetricsStore';
import { useUserStore } from '@/store/userStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('shows no +0.0 in inches', async () => {
  await i18nReady;
  await i18n.changeLanguage('en');
  useUserStore.setState((s) => ({ profile: { ...s.profile, unitPreference: 'lb' } }));
  const row = (date: string, waistCm: number) => ({ id: date, date, waistCm, createdAt: date, updatedAt: date });
  useBodyMetricsStore.setState({ metrics: [row('2026-11-20', 80), row('2026-12-20', 80.1)] });
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => { root.render(createElement(MeasurementTrendsCard)); });
  const line = host.querySelector('.body-height__now')!.textContent!;
  expect(line).toContain('0.0');
  expect(line).not.toMatch(/[+−]0\.0/);
  await act(async () => { root.unmount(); });
});
