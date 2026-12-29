// @vitest-environment jsdom
// limelog#390: Finish asks about sets typed but not ticked, which are not synced.
// limelog#389: a workout with no set done is not saved as one.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConfirmOptions } from '@/components/confirmContext';
import { useLogStore } from '@/store/logStore';
import { click, currentSets, logged, planned, renderWorkout, unmountWorkout } from '@/test/renderWorkout';
import type { SetLog } from '@/types/logging';

afterEach(unmountWorkout);

const set = (n: number, over: Partial<SetLog> = {}): SetLog => ({
  id: `set-${n}`, sessionLogId: 'log-now', exerciseId: 'ex-squat', setNumber: n,
  weightKg: 100, reps: 5, rpe: null, completed: false, ...over,
});
const finish = (host: HTMLElement) => click(host.querySelector('.workout-finish-btn')!);
const log = () => useLogStore.getState().sessionLogs.find((l) => l.id === 'log-now');

describe('sets typed but not ticked (#390)', () => {
  const sets = [set(1, { completed: true }), set(2), set(3, { weightKg: null, reps: 4 })];

  it('are ticked and sent, with the weight their row showed', async () => {
    const confirm = vi.fn(async (_: ConfirmOptions) => true);
    const host = await renderWorkout({ exercises: [planned({ targetWeight: 90 })], logs: [logged({ sets })], confirm });
    await finish(host);
    expect(confirm.mock.calls[0][0].message).toContain('2 sets');
    expect(currentSets().map((s) => [s.completed, s.weightKg])).toEqual([[true, 100], [true, 100], [true, 90]]);
  });

  it('stay out when asked to, and the workout is still finished', async () => {
    const confirm = vi.fn(async (o: ConfirmOptions) => { o.onAlt?.(); return false; });
    const host = await renderWorkout({ logs: [logged({ sets })], confirm });
    await finish(host);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(log()?.finalizedAt).toBeTruthy();
    expect(currentSets().filter((s) => s.completed)).toHaveLength(1);
  });

  it('closing the question goes back to the workout', async () => {
    const host = await renderWorkout({ logs: [logged({ sets })], confirm: async () => false });
    await finish(host);
    expect(log()?.finalizedAt).toBeUndefined();
    expect(currentSets()).toEqual(sets);
  });

  it('are not asked about without reps, or when every set is ticked', async () => {
    const confirm = vi.fn(async (_: ConfirmOptions) => true);
    const host = await renderWorkout({ logs: [logged({ sets: [set(1, { completed: true }), set(2, { reps: null })] })], confirm });
    await finish(host);
    expect(confirm).not.toHaveBeenCalled();
    expect(log()?.finalizedAt).toBeTruthy();
  });
});

describe('a workout with no set done (#389)', () => {
  it('is discarded on yes', async () => {
    const host = await renderWorkout();
    await finish(host);
    expect(log()).toBeUndefined();
  });

  it('stays open on no', async () => {
    const host = await renderWorkout({ confirm: async () => false });
    await finish(host);
    expect(log()).toBeDefined();
    expect(log()?.finalizedAt).toBeUndefined();
  });

  it('is asked about when the only typed sets are left out', async () => {
    const confirm = vi.fn(async (o: ConfirmOptions) => { o.onAlt?.(); return false; });
    const host = await renderWorkout({ logs: [logged({ sets: [set(1)] })], confirm });
    await finish(host);
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(log()?.finalizedAt).toBeUndefined();
  });
});
