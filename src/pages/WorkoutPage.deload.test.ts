// @vitest-environment jsdom
// No next-weight hint from Coach in a deload phase.
import { act } from 'react';
import { afterEach, expect, it } from 'vitest';
import { useProgramStore } from '@/store/programStore';
import { useLogStore } from '@/store/logStore';
import { SQUAT, click, currentSets, logged, planned, renderWorkout, setRows, unmountWorkout } from '@/test/renderWorkout';
import type { SessionLog } from '@/types/logging';

afterEach(unmountWorkout);

function past(daysAgo: number, weightKg: number, template = 's-1'): SessionLog {
  const at = new Date(Date.now() - daysAgo * 86_400_000).toISOString();
  const sets = [1, 2, 3].map((n) => ({
    id: `${daysAgo}-${n}`, sessionLogId: `past-${daysAgo}`, exerciseId: SQUAT.id, setNumber: n,
    weightKg, reps: 5, rpe: null, completed: true,
  }));
  return logged({ id: `past-${daysAgo}`, sessionTemplateId: template, loggedAt: at, finalizedAt: at, sets });
}
const normal = [past(14, 100), past(11, 100)];
const hint = (host: HTMLElement) => host.querySelector('.coach-hint');

it('is hidden in a deload phase, and the session logs and finishes as usual', async () => {
  const host = await renderWorkout({ phase: 'deload', logs: [logged(), ...normal] });
  expect(hint(host)).toBeNull();
  for (const i of [0, 1, 2]) await click(setRows(host)[i].done);
  expect(currentSets().map((s) => [s.weightKg, s.reps, s.completed])).toEqual(Array(3).fill([100, 5, true]));
  await click(host.querySelector('.workout-finish-btn')!);
  expect(document.querySelector('.weight-up-modal')).toBeNull();
  expect(useLogStore.getState().sessionLogs.find((l) => l.id === 'log-now')!.finalizedAt).toBeDefined();
});

it('is shown in a normal phase', async () => {
  const host = await renderWorkout({ logs: [logged(), ...normal] });
  expect(hint(host)!.textContent).toContain('105 kg');
});

it('is back in the first session after a deload, from the last normal weight', async () => {
  const host = await renderWorkout({ logs: [logged(), ...normal, past(7, 70, 'easy'), past(4, 70, 'easy')] });
  await act(async () => {
    const [p] = useProgramStore.getState().programs;
    useProgramStore.setState({
      programs: [{
        ...p,
        phases: [...p.phases, { ...p.phases[0], id: 'ph-2', type: 'deload', orderIndex: 1 }],
        sessions: [...p.sessions, { ...p.sessions[0], id: 'easy', phaseId: 'ph-2', exercises: [planned({ id: 'se-e', sessionId: 'easy' })] }],
      }],
    });
  });
  expect(hint(host)!.textContent).toContain('105 kg');
});
