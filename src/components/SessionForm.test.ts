// @vitest-environment jsdom
// limelog#355: the session editor is a form. Nothing is written until Save,
// loading a template over exercises asks first (LL-1), and a removed row can
// be put back (LL-2).
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import i18n, { setLanguage } from '@/i18n';
import { ConfirmContext } from '@/components/confirmContext';
import { useProgramStore } from '@/store/programStore';
import { click, enter } from '@/test/renderWorkout';
import { SessionEditor } from './SessionEditor';
import { useUndoStore } from './undo';

beforeAll(async () => {
  await setLanguage('en');
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root;
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
});

const slot = (id: string, sets: number, orderIndex = 0) => ({ id, sessionId: 's', exerciseId: id, orderIndex, targetSets: sets, targetReps: '5' });
const saved = () => useProgramStore.getState().programs[0].sessions[0];
const ids = () => saved().exercises.map((e) => e.exerciseId);
const button = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
const form = () => document.querySelector('.kit-form');
const rowNames = () => [...document.querySelectorAll('.se-row__name')].map((e) => e.textContent);
const submit = () => click(document.querySelector('.kit-form [type="submit"]')!);

async function open(exercises: ReturnType<typeof slot>[], answer = true) {
  const session = { id: 's', programId: 'p', phaseId: 'ph', name: 'Legs', dayOfWeek: 1 as const, orderIndex: 0, exercises };
  useProgramStore.setState({
    programs: [{ id: 'p', name: 'P', status: 'active', phases: [], sessions: [session] }] as never,
    exercises: ['a', 'b', 'x', 'y'].map((id) => ({ id, name: id.toUpperCase() })) as never,
    workoutTemplates: [{ id: 'tpl', name: 'Push', exercises: [{ ...slot('a', 3), restSeconds: 180 }, slot('b', 3, 1)] }] as never,
  });
  const confirm = vi.fn(async (_: { title?: string; message: string }) => answer);
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  await act(async () => {
    root.render(createElement(ConfirmContext.Provider, { value: confirm }, createElement(SessionEditor, { session })));
  });
  await click(document.querySelector('.session-editor__toggle')!);
  return confirm;
}

async function load() {
  await click(button(i18n.t('program.loadTemplate')));
  await click(button(i18n.t('program.load')));
}

it('asks before replacing exercises, and Cancel leaves them as they were', async () => {
  const confirm = await open([slot('x', 5)], false);
  await load();
  expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
    title: 'Load Push?',
    message: 'The exercise in Legs is replaced by the 2 in Push. This can’t be undone.',
    confirmLabel: 'Load',
  }));
  expect(rowNames()).toEqual(['X']);
});

it('replaces them on Load, and keeps them on Save', async () => {
  await open([slot('x', 5), slot('y', 5, 1)]);
  await load();
  expect(ids()).toEqual(['x', 'y']);
  await submit();
  expect(ids()).toEqual(['a', 'b']);
  expect(saved().exercises[0].restSeconds).toBe(180);
  expect(form()).toBeNull();
});

it('loads into an empty session without asking', async () => {
  const confirm = await open([]);
  await load();
  expect(confirm).not.toHaveBeenCalled();
  expect(rowNames()).toEqual(['A', 'B']);
});

it('writes name, day and a new exercise only on Save', async () => {
  await open([slot('x', 5, 2)]);
  await enter(document.querySelector('.kit-form input.kit-input') as HTMLInputElement, 'Heavy legs');
  await click(button(i18n.t('program.days.fri')));
  await click(button(i18n.t('common.add')));
  expect([saved().name, saved().dayOfWeek, ids()]).toEqual(['Legs', 1, ['x']]);
  await submit();
  expect([saved().name, saved().dayOfWeek, ids()]).toEqual(['Heavy legs', 5, ['x', 'a']]);
  // The new one sorts after the old one.
  expect(saved().exercises[1].orderIndex).toBe(3);
});

it('asks for a name, and asks before throwing changes away', async () => {
  const confirm = await open([slot('x', 5)]);
  const name = document.querySelector('.kit-form input.kit-input') as HTMLInputElement;
  await enter(name, '  ');
  await submit();
  expect(document.querySelector('.kit-field__error')?.textContent).toContain('Enter a name.');
  expect(saved().name).toBe('Legs');
  await click(button(i18n.t('common.cancel')));
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(form()).toBeNull();
});

it('takes a removed exercise back, and Esc in its menu leaves the form open', async () => {
  const confirm = await open([slot('x', 3), slot('y', 4, 1)]);
  const menu = () => click(document.querySelector('.se-row .kit-icon-btn')!);
  await menu();
  await act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
  expect([document.querySelector('[role="menu"]'), confirm.mock.calls.length]).toEqual([null, 0]);
  expect(form()).not.toBeNull();
  await menu();
  await click(button(i18n.t('library.remove')));
  expect(rowNames()).toEqual(['Y']);
  await act(async () => useUndoStore.getState().offer!.restore!());
  expect(rowNames()).toEqual(['X', 'Y']);
});

it('asks before deleting a session from its menu', async () => {
  const confirm = await open([slot('x', 3)]);
  await click(button(i18n.t('common.cancel')));
  await click(document.querySelector('.session-editor .kit-icon-btn')!);
  await click(button(i18n.t('common.deleteDots')));
  expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ confirmLabel: 'Delete' }));
  expect(useProgramStore.getState().programs[0].sessions.filter((s) => !s.retired)).toEqual([]);
});

it('saves a template without closing the form, and keeps the focus', async () => {
  await open([slot('x', 3)]);
  await click(button(i18n.t('program.saveAsTemplate')));
  await act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true, cancelable: true })); });
  expect(useProgramStore.getState().workoutTemplates.map((w) => w.name)).toEqual(['Push', 'Legs']);
  expect(form()).not.toBeNull();
  expect(document.activeElement?.textContent).toBe(i18n.t('program.saveAsTemplate'));
});

// limelog#355 (LL-2): a deleted template is its own record, undone in the store.
it('puts a deleted template back where it was', () => {
  root = createRoot(document.body.appendChild(document.createElement('div')));
  const templates = ['one', 'two', 'three'].map((id) => ({ id, name: id, exercises: [] }));
  useProgramStore.setState({ workoutTemplates: templates as never });
  const store = useProgramStore.getState();
  store.deleteWorkoutTemplate('two');
  store.restoreWorkoutTemplate(templates[1] as never, 1);
  store.restoreWorkoutTemplate(templates[1] as never, 1); // a second Undo
  expect(useProgramStore.getState().workoutTemplates.map((w) => w.id)).toEqual(['one', 'two', 'three']);
});
