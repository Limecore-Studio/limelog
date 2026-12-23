// @vitest-environment jsdom
// limelog#284, #290, #291, #296: what the workout screen records and offers.
import { afterEach, describe, expect, it } from 'vitest';
import {
  click, currentSets, enter, logged, planned, renderWorkout, setRows, typeKeys, unmountWorkout,
} from '@/test/renderWorkout';
import { useProgramStore } from '@/store/programStore';
import type { SetLog } from '@/types/logging';

afterEach(unmountWorkout);

const set = (n: number, over: Partial<SetLog> = {}): SetLog => ({
  id: `set-${n}`, sessionLogId: 'log-now', exerciseId: 'ex-squat', setNumber: n,
  weightKg: 100, reps: 5, rpe: null, completed: true, ...over,
});

const lastWeek = logged({
  id: 'log-before', loggedAt: '2026-12-01T10:00:00.000Z', finalizedAt: '2026-12-01T11:00:00.000Z',
  sets: [set(1, { sessionLogId: 'log-before', id: 'old-1' })],
});

const finish = (host: HTMLElement) => click(host.querySelector('.workout-finish-btn')!);
const target = () => useProgramStore.getState().programs[0].sessions[0].exercises[0].targetWeight;

describe('the weight a row offers', () => {
  it('is logged when only the reps were typed (#284)', async () => {
    const host = await renderWorkout({ logs: [logged(), lastWeek] });
    await typeKeys(setRows(host)[0].reps, '6');
    expect(setRows(host)[0].weight.placeholder).toBe('100');
    await click(setRows(host)[0].done);
    expect(currentSets()[0]).toMatchObject({ weightKg: 100, reps: 6, completed: true });
  });
});

describe('Load the bar', () => {
  it('is there for a planned set not touched yet, and fills it (2.0.1)', async () => {
    const host = await renderWorkout({ exercises: [planned({ targetWeight: 100 })] });
    const open = [...host.querySelectorAll('.ex-section__add')].find((b) => b.textContent?.includes('Load the bar'));
    expect(open).toBeTruthy();
    await click(open!);
    await click(document.querySelector('.plate-keypad__plate:last-child')!);
    await click(document.querySelector('.kit-sheet .kit-btn--primary')!);
    expect(currentSets()).toHaveLength(1);
    expect(currentSets()[0].weightKg).toBeGreaterThan(100);
    expect(currentSets()[0].completed).toBe(false);
  });
});

describe('reps', () => {
  it('are whole numbers, in a planned row and in a logged one (#295)', async () => {
    const host = await renderWorkout();
    // Set in one go: jsdom, unlike a browser, forgets the text of "8.".
    await enter(setRows(host)[0].reps, '8.5');
    expect(currentSets()[0].reps).toBe(8);
    await typeKeys(setRows(host)[1].reps, '12');
    expect(currentSets()[1].reps).toBe(12);
  });
});

describe('Apply & finish', () => {
  it('targets the weight lifted plus the increase (#290)', async () => {
    const host = await renderWorkout({ logs: [logged({ sets: [set(1), set(2), set(3)] })] });
    await finish(host);
    await click(document.querySelector('.kit-sheet .kit-btn--primary')!);
    expect(target()).toBe(105);
  });

  it('offers nothing after one of three planned sets (#291)', async () => {
    const host = await renderWorkout({ logs: [logged({ sets: [set(1, { reps: 6 })] })] });
    await finish(host);
    expect(document.querySelector('.weight-up-modal')).toBeNull();
  });

  it('offers nothing when no weight was logged', async () => {
    const bare = { weightKg: null };
    const host = await renderWorkout({ logs: [logged({ sets: [set(1, bare), set(2, bare), set(3, bare)] })] });
    await finish(host);
    expect(document.querySelector('.weight-up-modal')).toBeNull();
  });
});

describe('the finish offer and the program (#331)', () => {
  const done = () => logged({ sets: [set(1), set(2), set(3)] });

  it('leaves a higher programmed weight alone', async () => {
    const host = await renderWorkout({ exercises: [planned({ targetWeight: 120 })], logs: [done()] });
    await finish(host);
    expect(document.querySelector('.weight-up-modal')).toBeNull();
    expect(target()).toBe(120);
  });

  it('offers nothing in a deload phase', async () => {
    const host = await renderWorkout({ phase: 'deload', logs: [done()] });
    await finish(host);
    expect(document.querySelector('.weight-up-modal')).toBeNull();
  });
});

describe('the finish offer and Coach', () => {
  it('offers no increase for a lift Coach wants to deload', async () => {
    const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    const flat = [35, 28, 21, 14, 7].map((d) => logged({
      id: `log-${d}`, loggedAt: ago(d), finalizedAt: ago(d), sets: [set(1), set(2), set(3)],
    }));
    const host = await renderWorkout({ logs: [logged({ sets: [set(1), set(2), set(3)] }), ...flat] });
    await finish(host);
    expect(document.querySelector('.weight-up-modal')).toBeNull();
  });
});

describe('the same exercise planned twice (#296)', () => {
  const twice = [planned(), planned({ id: 'se-2', orderIndex: 1 })];
  const counters = (host: HTMLElement) =>
    [...host.querySelectorAll('.ex-section__counter-done')].map((e) => e.textContent);

  it('counts a set for its own slot only', async () => {
    const host = await renderWorkout({ exercises: twice });
    const second = host.querySelectorAll('.ex-section')[1] as HTMLElement;
    await click(setRows(second)[0].done);
    expect(counters(host)).toEqual(['0', '1']);
    expect(currentSets()[0].slotId).toBe('se-2');
  });

  it('numbers sets apart across slots', async () => {
    const host = await renderWorkout({ exercises: twice });
    const [a, b] = [...host.querySelectorAll('.ex-section')] as HTMLElement[];
    await click(setRows(a)[0].done);
    await click(setRows(b)[0].done);
    expect(currentSets().map((s) => [s.slotId, s.setNumber])).toEqual([['se-1', 1], ['se-2', 2]]);
    expect(setRows(b)[0].done.getAttribute('aria-label')).toContain('1');
  });

  it('counts a workout saved before slots for the first one', async () => {
    const host = await renderWorkout({ exercises: twice, logs: [logged({ sets: [set(1), set(2)] })] });
    expect(counters(host)).toEqual(['2', '0']);
  });
});

describe('a finished workout', () => {
  it('cannot be edited by going back to it (#298)', async () => {
    const host = await renderWorkout({ logs: [logged({ finalizedAt: new Date().toISOString() })] });
    expect(host.querySelectorAll('input')).toHaveLength(0);
  });
});
