// @vitest-environment jsdom
// limelog#355 (LL-2): removing an exercise from a program offers Undo on the
// screen where it is removed, and Undo puts it back where it was.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { expect, it } from 'vitest';
import { setLanguage } from '@/i18n';
import { ConfirmContext } from '@/components/confirmContext';
import { useProgramStore } from '@/store/programStore';
import { click, planned } from '@/test/renderWorkout';
import { ProgramPage } from './ProgramPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('offers Undo on the program it was removed from', async () => {
  await setLanguage('en');
  const exercises = [planned({ id: 'a' }), planned({ id: 'b' })];
  const session = { id: 's', programId: 'p', phaseId: 'ph', name: 'Legs', dayOfWeek: 1, orderIndex: 0, exercises };
  const program = {
    id: 'p', userId: 'local', name: 'Block', status: 'active', createdAt: '2026-12-01T00:00:00Z',
    phases: [{ id: 'ph', programId: 'p', name: 'Base', type: 'accumulation', orderIndex: 0, weekStart: 1, weekEnd: 4 }],
    sessions: [session],
  };
  useProgramStore.setState({ programs: [program] as never, activeProgram: program as never, exercises: [] });
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => {
    root.render(createElement(ConfirmContext.Provider, { value: async () => true },
      createElement(MemoryRouter, null, createElement(ProgramPage))));
  });
  const rows = () => document.querySelectorAll('.se-row').length;
  if (!document.querySelector('.session-editor__toggle')) await click(document.querySelector('.program-card')!);
  await click(document.querySelector('.session-editor__toggle')!);

  await click(document.querySelector('.se-row .kit-icon-btn')!);
  await click([...document.querySelectorAll('[role="menuitem"]')].pop()!);
  expect(rows()).toBe(1);
  await click(document.querySelector('.undo-bar button')!);
  expect(rows()).toBe(2);
  await act(async () => root.unmount());
});
