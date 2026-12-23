// @vitest-environment jsdom
// Typing a set does not redo Coach over the whole history.
import { afterEach, expect, it, vi } from 'vitest';
import { SQUAT, enter, logged, renderWorkout, setRows, unmountWorkout } from '@/test/renderWorkout';

const calls = vi.hoisted(() => ({ n: 0 }));
vi.mock('@/lib/coach/forExercise', async (original) => {
  const real = await original<typeof import('@/lib/coach/forExercise')>();
  return { coachFor: (...args: Parameters<typeof real.coachFor>) => { calls.n++; return real.coachFor(...args); } };
});

afterEach(unmountWorkout);

it('keeps the hint and does not recompute it on a keystroke', async () => {
  const at = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const sets = [1, 2, 3].map((n) => ({
    id: `p${n}`, sessionLogId: 'past', exerciseId: SQUAT.id, setNumber: n, weightKg: 100, reps: 5, rpe: null, completed: true,
  }));
  const now = logged({ sets: [{ id: 'n1', sessionLogId: 'log-now', exerciseId: SQUAT.id, slotId: 'se-1', setNumber: 1, weightKg: null, reps: null, rpe: null, completed: false }] });
  const host = await renderWorkout({ logs: [now, logged({ id: 'past', loggedAt: at, finalizedAt: at, sets })] });
  const hint = () => host.querySelector('.coach-hint')!.textContent;
  expect(hint()).toContain('105 kg');
  const before = calls.n;
  await enter(setRows(host)[0].weight, '60');
  expect(calls.n).toBe(before);
  expect(hint()).toContain('105 kg');
});
