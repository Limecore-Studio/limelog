// @vitest-environment jsdom
// limelog#289: the first key in a planned row turns it into a real set; the
// input must survive that with its focus, or every later digit is lost.
import { afterEach, describe, expect, it } from 'vitest';
import { currentSets, renderWorkout, setRows, typeKeys, unmountWorkout } from '@/test/renderWorkout';

afterEach(unmountWorkout);

describe('typing into a planned set', () => {
  it.each([
    ['weight', '65', 'weightKg', 65],
    ['reps', '12', 'reps', 12],
    ['rpe', '10', 'rpe', 10],
  ] as const)('keeps the focus and every digit of the %s', async (field, keys, stored, value) => {
    const host = await renderWorkout();
    const input = setRows(host)[0][field];
    await typeKeys(input, keys);
    expect(currentSets()).toHaveLength(1);
    expect(currentSets()[0][stored]).toBe(value);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe(keys);
  });

  it('keeps the focus in the next planned row too', async () => {
    const host = await renderWorkout();
    await typeKeys(setRows(host)[0].weight, '60');
    const second = setRows(host)[1].weight;
    await typeKeys(second, '65');
    expect(currentSets().map((s) => s.weightKg)).toEqual([60, 65]);
    expect(document.activeElement).toBe(second);
  });
});
