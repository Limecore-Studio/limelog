// @vitest-environment jsdom
// limelog#402: setup ends with Today's three choices, and does what they do.
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import i18n, { i18nReady } from '@/i18n';

const starter = vi.hoisted(() => ({ fail: false }));
vi.mock('@/data/starterProgram', async (original) => {
  const real = await original<typeof import('@/data/starterProgram')>();
  return {
    ...real,
    createStarterProgram: (...args: Parameters<typeof real.createStarterProgram>) =>
      starter.fail ? Promise.reject(new Error('no')) : real.createStarterProgram(...args),
  };
});

const { OnboardingFlow } = await import('./OnboardingFlow');
const { useProgramStore } = await import('@/store/programStore');
const { useLogStore } = await import('@/store/logStore');

let host: HTMLDivElement;
let root: Root;
const done = vi.fn();

beforeAll(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18nReady;
  await i18n.changeLanguage('en');
  Element.prototype.scrollIntoView ??= () => {};
});

beforeEach(async () => {
  localStorage.clear();
  starter.fail = false;
  done.mockClear();
  window.history.replaceState(null, '', '/');
  useProgramStore.setState({ programs: [], activeProgram: null, exercises: [] });
  useLogStore.setState({ sessionLogs: [] });
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  await act(async () => root.render(createElement(OnboardingFlow, { onDone: done })));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

function button(key: string): HTMLButtonElement {
  const found = [...host.querySelectorAll('button')].find((b) => b.textContent === i18n.t(key));
  if (!found) throw new Error(`no button for ${key}`);
  return found;
}

const tap = (key: string) => act(async () => button(key).click());

async function toChoices() {
  await tap('common.continue');
  await tap('onboarding.getStarted');
}

/** The choices load their code on demand. */
const finished = () => act(async () => { await vi.waitFor(() => expect(done).toHaveBeenCalled()); });

it('is language, welcome, then the three choices', async () => {
  await toChoices();
  expect(host.querySelectorAll('.onb-bar')).toHaveLength(3);
  expect(host.textContent).toContain(i18n.t('onboarding.startTitle'));
  for (const key of ['today.starterUse', 'today.emptyWorkout', 'today.starterOwn', 'onboarding.skip']) button(key);
});

it('creates the ready-made program once on a double tap and opens Today', async () => {
  await toChoices();
  await act(async () => {
    button('today.starterUse').click();
    button('today.starterUse').click();
  });
  await finished();
  const { programs, activeProgram } = useProgramStore.getState();
  expect(programs).toHaveLength(1);
  expect(activeProgram?.id).toBe(programs[0].id);
  expect(done).toHaveBeenCalledTimes(1);
  expect(window.location.pathname).toBe('/today');
  expect(localStorage.getItem('limelog.onboarded')).toBe('1');
});

it('does not copy a starter program that is already on the device', async () => {
  const { createStarterProgram } = await import('@/data/starterProgram');
  const first = await createStarterProgram(i18n.t);
  useProgramStore.getState().deactivateProgram(first.id);
  await toChoices();
  await tap('today.starterUse');
  await finished();
  const { programs, activeProgram } = useProgramStore.getState();
  expect(programs).toHaveLength(1);
  expect(activeProgram?.id).toBe(first.id);
});

it('still lets the person in when the program cannot be created', async () => {
  starter.fail = true;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await toChoices();
  await tap('today.starterUse');
  await finished();
  expect(useProgramStore.getState().programs).toHaveLength(0); // so Today offers it again
  expect(window.location.pathname).toBe('/today');
  expect(localStorage.getItem('limelog.onboarded')).toBe('1');
});

it('opens an empty workout straight away, with Today behind it', async () => {
  await toChoices();
  await tap('today.emptyWorkout');
  await finished();
  const [log, ...more] = useLogStore.getState().sessionLogs;
  expect(more).toHaveLength(0);
  expect(window.location.pathname).toBe(`/workout/${log.id}`);
});

it('opens the program page for your own program', async () => {
  await toChoices();
  await tap('today.starterOwn');
  await finished();
  expect(window.location.pathname).toBe('/program');
  expect(useProgramStore.getState().programs).toHaveLength(0);
});

it('can be skipped, which makes nothing and saves no goal', async () => {
  await tap('onboarding.skip');
  expect(done).toHaveBeenCalledTimes(1);
  expect(useProgramStore.getState().programs).toHaveLength(0);
  expect(useLogStore.getState().sessionLogs).toHaveLength(0);
  expect(localStorage.getItem('limelog.trainingGoal')).toBeNull();
  expect(localStorage.getItem('limelog.onboarded')).toBe('1');
});

// The app's gate drops setup as soon as a workout exists, and the router then
// reads the address. It has to be the workout's by then. Outside act(), so
// that React flushes when it does in the app.
it('has the workout address set before the new workout ends setup', async () => {
  let seen = '';
  const Gate = () => {
    const count = useLogStore((s) => s.sessionLogs.length);
    if (count === 0) return createElement(OnboardingFlow, { onDone: done });
    seen ||= window.location.pathname;
    return null;
  };
  await act(async () => root.render(createElement(Gate)));
  await toChoices();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  try {
    button('today.emptyWorkout').click();
    await vi.waitFor(() => expect(seen).not.toBe(''));
    expect(seen).toBe(`/workout/${useLogStore.getState().sessionLogs[0].id}`);
    expect(done).toHaveBeenCalledTimes(1);
  } finally {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  }
});
