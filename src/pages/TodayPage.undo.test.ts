// @vitest-environment jsdom
// limelog#319: a finished one-off workout can be undone and removed, and its
// record goes with it.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it } from 'vitest';
import i18n, { i18nReady } from '@/i18n';
import { ConfirmContext } from '@/components/confirmContext';
import { TodayPage } from '@/pages/TodayPage';
import { useLogStore } from '@/store/logStore';
import { useProgramStore } from '@/store/programStore';
import type { Program } from '@/types/program';
import type { SessionLog } from '@/types/logging';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => { document.body.innerHTML = ''; localStorage.clear(); });

const finished = (hoursAgo: number, over: Partial<SessionLog> = {}): SessionLog => {
  const at = new Date(Date.now() - hoursAgo * 3600_000).toISOString();
  return {
    id: 'log', sessionTemplateId: 's', programId: 'p', loggedAt: at, finalizedAt: at, perceivedFatigue: null,
    sets: [{ id: 'set', sessionLogId: 'log', exerciseId: 'sq', setNumber: 1, weightKg: 1000, reps: 12, rpe: null, completed: true }],
    ...over,
  };
};

async function render(log: SessionLog) {
  await i18nReady;
  await i18n.changeLanguage('en');
  const session = { id: 's', programId: 'p', phaseId: 'ph', name: 'Empty workout', oneOff: true, dayOfWeek: 1, orderIndex: 0, exercises: [] };
  useProgramStore.setState({
    programs: [{ id: 'p', name: 'My training', phases: [], sessions: [session] }] as unknown as Program[], activeProgram: null,
  });
  useLogStore.setState({
    sessionLogs: [log], stallFlags: [],
    exercisePRs: [{ id: 'pr', exerciseId: 'sq', exerciseName: 'Squat', weightKg: 1000, reps: 12, oneRepMaxKg: 1400, sessionId: 'log', date: '2026-12-22', createdAt: log.loggedAt }],
  });
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(ConfirmContext.Provider, { value: async () => true },
      createElement(MemoryRouter, null, createElement(TodayPage))));
  });
  const button = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === label);
  const press = (label: string) => act(async () => { button(label)!.click(); });
  return { root, button, press };
}

it('offers Undo for a one-off, then Discard; the record goes with it', async () => {
  const { root, press } = await render(finished(1));
  await press(i18n.t('today.undo'));
  expect(useLogStore.getState().exercisePRs).toEqual([]);
  await press(i18n.t('today.discard'));
  expect(useLogStore.getState().sessionLogs).toEqual([]);
  await act(async () => { root.unmount(); });
});

it.each<[string, SessionLog]>([
  ['finished two days ago', finished(48)],
  ['pulled from the cloud', finished(1, { origin: 'cloud' })],
  ['whose program was deleted', finished(1, { sessionTemplateId: 'gone' })],
])('no Undo for one %s', async (_, log) => {
  const { root, button } = await render(log);
  expect(button(i18n.t('today.undo'))).toBeUndefined();
  await act(async () => { root.unmount(); });
});
