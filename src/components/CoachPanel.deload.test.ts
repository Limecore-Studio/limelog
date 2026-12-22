// @vitest-environment jsdom
// Progress > Coach gives the workout hint's deload set count: the planned sets,
// not the number of sets at the top weight.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import i18n, { i18nReady } from '@/i18n';
import { useProgramStore } from '@/store/programStore';
import { useLogStore } from '@/store/logStore';
import { SQUAT, logged, planned } from '@/test/renderWorkout';
import { coachFor } from '@/lib/coach/forExercise';
import { localDateKey } from '@/utils/localDate';
import { CoachPanel } from './CoachPanel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('agrees with the workout hint', async () => {
  await i18nReady;
  await i18n.changeLanguage('en');
  // One top set and four back-offs, the same for five weeks.
  const logs = [35, 28, 21, 14, 7, 1].map((ago) => {
    const at = new Date(Date.now() - ago * 86_400_000).toISOString();
    const sets = [100, 85, 85, 85, 85].map((weightKg, i) => ({
      id: `${ago}-${i}`, sessionLogId: `l${ago}`, exerciseId: SQUAT.id, setNumber: i + 1,
      weightKg, reps: 5, rpe: null, completed: true,
    }));
    return logged({ id: `l${ago}`, loggedAt: at, finalizedAt: at, sets });
  });
  const slot = planned({ targetSets: 5 });
  useLogStore.setState({ sessionLogs: logs });
  useProgramStore.setState({
    exercises: [{ ...SQUAT, primaryMuscle: 'Quads' }],
    programs: [{
      id: 'p-1', status: 'active',
      phases: [{ id: 'ph-1', type: 'accumulation', orderIndex: 0 }],
      sessions: [{ id: 's-1', phaseId: 'ph-1', exercises: [slot] }],
    } as never],
  });
  const hint = coachFor(logs, SQUAT, slot, 'kg', localDateKey(new Date()))!.plateau!;
  expect(hint.deload.sets).toBe(3);
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => { root.render(createElement(CoachPanel)); });
  expect(host.querySelector('.coach-stalled__deload')!.textContent).toContain('3×5');
  await act(async () => root.unmount());
});
