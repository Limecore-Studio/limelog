// @vitest-environment jsdom
// limelog#355 (LL-1): loading a template over exercises asks first.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeAll, expect, it, vi } from 'vitest';
import i18n, { setLanguage } from '@/i18n';
import { ConfirmContext } from '@/components/confirmContext';
import { useProgramStore } from '@/store/programStore';
import { SessionEditor } from './SessionEditor';

beforeAll(async () => {
  await setLanguage('en');
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const slot = (id: string, sets: number) => ({ id, sessionId: 's', exerciseId: id, orderIndex: 0, targetSets: sets, targetReps: '5' });

async function load(exercises: ReturnType<typeof slot>[], answer: boolean) {
  const session = { id: 's', programId: 'p', phaseId: 'ph', name: 'Legs', dayOfWeek: 1 as const, orderIndex: 0, exercises };
  const program = { id: 'p', name: 'P', status: 'active' as const, phases: [], sessions: [session] };
  useProgramStore.setState({
    programs: [program] as never,
    workoutTemplates: [{ id: 'tpl', name: 'Push', exercises: [slot('a', 3), slot('b', 3)] }] as never,
  });
  const confirm = vi.fn(async (_: { title?: string; message: string }) => answer);
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(ConfirmContext.Provider, { value: confirm }, createElement(SessionEditor, { session, program: program as never })));
  });
  const press = async (text: string) => {
    const button = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
    await act(async () => { button.click(); });
  };
  await act(async () => { (host.querySelector('.session-editor__toggle') as HTMLButtonElement).click(); });
  await press(i18n.t('program.loadTemplate'));
  await press(i18n.t('program.load'));
  await act(async () => root.unmount());
  host.remove();
  return { confirm, now: useProgramStore.getState().programs[0].sessions[0].exercises.map((e) => e.exerciseId) };
}

it('asks before replacing exercises, and Cancel leaves them as they were', async () => {
  const { confirm, now } = await load([slot('x', 5)], false);
  expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
    title: 'Load Push?',
    message: 'The exercise in Legs is replaced by the 2 in Push. This can’t be undone.',
    confirmLabel: 'Load',
  }));
  expect(now).toEqual(['x']);
});

it('replaces them on Load', async () => {
  const { now } = await load([slot('x', 5), slot('y', 5)], true);
  expect(now).toEqual(['a', 'b']);
});

it('loads into an empty session without asking', async () => {
  const { confirm, now } = await load([], false);
  expect(confirm).not.toHaveBeenCalled();
  expect(now).toEqual(['a', 'b']);
});

// limelog#355 (LL-2): the store side of the other two undos.
it('puts a removed exercise and a deleted template back where they were', () => {
  const exercises = [slot('x', 3), slot('y', 4), slot('z', 5)];
  const session = { id: 's', programId: 'p', phaseId: 'ph', name: 'Legs', dayOfWeek: 1, orderIndex: 0, exercises };
  const templates = ['one', 'two', 'three'].map((id) => ({ id, name: id, exercises: [] }));
  useProgramStore.setState({ programs: [{ id: 'p', status: 'active', phases: [], sessions: [session] }] as never, workoutTemplates: templates as never });
  const store = useProgramStore.getState();
  const rows = () => useProgramStore.getState().programs[0].sessions[0].exercises;

  store.removeSessionExercise('s', 'y');
  store.deleteWorkoutTemplate('two');
  store.restoreSessionExercise('s', exercises[1], 1);
  store.restoreWorkoutTemplate(templates[1] as never, 1);
  store.restoreSessionExercise('s', exercises[1], 1); // a second Undo

  expect(rows()).toEqual(exercises);
  expect(useProgramStore.getState().workoutTemplates.map((w) => w.id)).toEqual(['one', 'two', 'three']);
});
