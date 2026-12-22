// @vitest-environment jsdom
// limelog#355 (LL-13): the rest time reads as minutes and seconds, and "Last"
// uses the language's short date.
import { afterEach, expect, it } from 'vitest';
import { click, logged, planned, renderWorkout, unmountWorkout } from '@/test/renderWorkout';

afterEach(unmountWorkout);

it('writes the rest as 2:30 and the last session as a short date', async () => {
  const year = new Date().getFullYear();
  const set = { id: 'st', sessionLogId: 'old', exerciseId: 'ex-squat', setNumber: 1, weightKg: 100, reps: 5, completed: true };
  const host = await renderWorkout({
    exercises: [planned({ restSeconds: 150 })],
    logs: [logged(), logged({ id: 'old', loggedAt: `${year}-01-06T10:00:00Z`, completedAt: `${year}-01-06T11:00:00Z`, sets: [set] as never })],
  });
  expect(host.querySelector('.rest-bar__label-ex')!.textContent).toContain('2:30');
  await click(host.querySelector('.rest-bar__start')!);
  expect(host.querySelector('.rest-bar__seconds')!.textContent).toBe('2:30');
  expect(host.querySelector('.ex-section__last-label')!.textContent).toMatch(/Jan 6|6 Jan/);
});
