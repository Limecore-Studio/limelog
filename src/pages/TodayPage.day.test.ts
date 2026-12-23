// @vitest-environment jsdom
// 2.0.1: an app left open overnight showed yesterday, and a few runs hid the
// deload suggestion.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import i18n, { i18nReady } from '@/i18n';
import { ConfirmContext } from '@/components/confirmContext';
import { TodayPage } from '@/pages/TodayPage';
import { useLogStore } from '@/store/logStore';
import { useProgramStore } from '@/store/programStore';
import type { Program } from '@/types/program';
import type { SessionLog } from '@/types/logging';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ''; localStorage.clear(); });

const at = (day: number, hour = 10) => new Date(2026, 11, day, hour).toISOString();
/** Four sets of 3 where the plan asks for 8. */
const missed = (day: number): SessionLog => ({
  id: `w${day}`, sessionTemplateId: 's', programId: 'p', loggedAt: at(day), finalizedAt: at(day, 11), perceivedFatigue: null,
  sets: [1, 2, 3, 4].map((n) => ({ id: `w${day}-${n}`, sessionLogId: `w${day}`, exerciseId: 'sq', setNumber: n, weightKg: 100, reps: 3, rpe: null, completed: true })),
});
const run = (day: number): SessionLog => ({ id: `r${day}`, activityType: 'run', durationSeconds: 1800, loggedAt: at(day), finalizedAt: at(day, 11), perceivedFatigue: null, sets: [] });

async function render(sessionLogs: SessionLog[]) {
  await i18nReady;
  await i18n.changeLanguage('en');
  const program = {
    id: 'p', name: 'Block', status: 'active',
    phases: [{ id: 'ph', programId: 'p', name: 'Acc', type: 'accumulation', orderIndex: 0, weekStart: 1, weekEnd: 4 }],
    sessions: [{ id: 's', programId: 'p', phaseId: 'ph', name: 'Legs', dayOfWeek: 1, orderIndex: 0,
      exercises: [{ id: 'se', sessionId: 's', exerciseId: 'sq', targetSets: 4, targetReps: '8', orderIndex: 0 }] }],
  } as unknown as Program;
  useProgramStore.setState({ programs: [program], activeProgram: program });
  useLogStore.setState({ sessionLogs, stallFlags: [], exercisePRs: [] });
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(ConfirmContext.Provider, { value: async () => true },
      createElement(MemoryRouter, null, createElement(TodayPage))));
  });
  return { root, host };
}

it('shows the new day when the app comes back after midnight', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(new Date(2026, 11, 21, 23, 50));
  const { root, host } = await render([]);
  expect(host.textContent).toContain('December 21');
  vi.setSystemTime(new Date(2026, 11, 22, 8, 0));
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  expect(host.textContent).toContain('December 22');
  await act(async () => { root.unmount(); });
  await vi.runAllTimersAsync();
});

it('still suggests a deload after a few runs', async () => {
  const lifts = [missed(14), missed(15), missed(16)];
  const { root, host } = await render(lifts);
  const banner = () => host.textContent!.includes(i18n.t('today.deloadSchedule', { missed: 12, total: 12 }));
  expect(banner()).toBe(true);
  await act(async () => { useLogStore.setState({ sessionLogs: [...lifts, run(17), run(18), run(19)] }); });
  expect(banner()).toBe(true);
  await act(async () => { root.unmount(); });
});
