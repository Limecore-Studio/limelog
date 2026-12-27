// Renders the real WorkoutPage in jsdom over seeded stores, for the bugs that
// only show on screen (limelog#289 and friends). Use in a test file that
// starts with `// @vitest-environment jsdom`.
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import i18n, { i18nReady } from '@/i18n';
import { ConfirmContext, type Confirm } from '@/components/confirmContext';
import { WorkoutPage } from '@/pages/WorkoutPage';
import { useProgramStore } from '@/store/programStore';
import { useLogStore } from '@/store/logStore';
import type { Exercise, PhaseType, Program, SessionExercise } from '@/types/program';
import type { SessionLog } from '@/types/logging';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export const SQUAT: Exercise = {
  id: 'ex-squat', name: 'Back Squat', movementPattern: 'squat', equipment: 'barbell',
} as Exercise;

export function planned(over: Partial<SessionExercise> = {}): SessionExercise {
  return { id: 'se-1', sessionId: 's-1', exerciseId: SQUAT.id, orderIndex: 0, targetSets: 3, targetReps: '5', ...over };
}

export function logged(over: Partial<SessionLog> = {}): SessionLog {
  return {
    id: 'log-now', sessionTemplateId: 's-1', programId: 'p-1',
    loggedAt: new Date().toISOString(), perceivedFatigue: null, sets: [], ...over,
  };
}

let root: Root | null = null;

export async function renderWorkout(opts: {
  exercises?: SessionExercise[];
  logs?: SessionLog[];
  library?: Exercise[];
  /** The session is in a phase of this type. */
  phase?: PhaseType;
  /** Answers the confirm dialogs; yes to everything by default. */
  confirm?: Confirm;
} = {}): Promise<HTMLElement> {
  await i18nReady;
  await i18n.changeLanguage('en');
  const program = {
    id: 'p-1', name: 'Program',
    phases: [{ id: 'ph-1', programId: 'p-1', name: 'Phase', type: opts.phase ?? 'accumulation', orderIndex: 0, weekStart: 1, weekEnd: 4 }],
    sessions: [{ id: 's-1', programId: 'p-1', phaseId: 'ph-1', name: 'Day A', dayOfWeek: 1, exercises: opts.exercises ?? [planned()] }],
  } as unknown as Program;
  useProgramStore.setState({ programs: [program], exercises: opts.library ?? [SQUAT] });
  useLogStore.setState({ sessionLogs: opts.logs ?? [logged()], exercisePRs: [], stallFlags: [] });

  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  await act(async () => {
    root!.render(
      createElement(ConfirmContext.Provider, { value: opts.confirm ?? (async () => true) },
        createElement(MemoryRouter, { initialEntries: ['/workout/log-now'] },
          createElement(Routes, null,
            createElement(Route, { path: '/workout/:logId', element: createElement(WorkoutPage) }),
            createElement(Route, { path: '*', element: null })))),
    );
  });
  return host;
}

export async function unmountWorkout(): Promise<void> {
  await act(async () => { root?.unmount(); });
  root = null;
  document.body.innerHTML = '';
  localStorage.clear();
}

export async function click(el: Element): Promise<void> {
  await act(async () => { (el as HTMLElement).click(); });
}

const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;

/** A whole value at once, as a paste or a keyboard suggestion does. */
export async function enter(el: HTMLInputElement, value: string): Promise<void> {
  await act(async () => {
    setValue.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** One key press at a time, into whatever holds the focus right then: an input
 *  that is replaced while typing loses the rest, as it does in the app. */
export async function typeKeys(el: Element, text: string): Promise<void> {
  await act(async () => { (el as HTMLElement).focus(); });
  for (const key of text) {
    const target = document.activeElement;
    if (!(target instanceof HTMLInputElement)) return;
    await act(async () => {
      setValue.call(target, target.value + key);
      target.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
}

export const currentSets = () => useLogStore.getState().sessionLogs.find((l) => l.id === 'log-now')!.sets;

/** The planned and logged set rows, top to bottom. */
export function setRows(host: HTMLElement) {
  return [...host.querySelectorAll('.ex-section__set-row')].map((row) => {
    const [weight, reps, rpe] = [...row.querySelectorAll('input')];
    return { row, done: row.querySelector('.ex-section__set-check')!, weight, reps, rpe };
  });
}
