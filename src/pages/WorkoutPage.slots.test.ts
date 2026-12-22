// @vitest-environment jsdom
// limelog#320: the same exercise planned twice. Each slot is offered its own
// weight and advice.
import { afterEach, describe, expect, it } from 'vitest';
import {
  SQUAT, click, currentSets, logged, planned, renderWorkout, setRows, unmountWorkout,
} from '@/test/renderWorkout';
import type { SetLog } from '@/types/logging';

afterEach(unmountWorkout);

const slots = [planned({ id: 'heavy', targetReps: '5' }), planned({ id: 'back', targetReps: '12', orderIndex: 1 })];

function past(daysAgo: number, tagged: boolean) {
  const sets: SetLog[] = [[100, 5], [100, 5], [100, 5], [80, 12], [80, 12], [80, 12]].map(([weightKg, reps], i) => ({
    id: `${daysAgo}-${i}`, sessionLogId: `past-${daysAgo}`, exerciseId: SQUAT.id, setNumber: i + 1,
    weightKg, reps, rpe: null, completed: true, ...(tagged ? { slotId: i < 3 ? 'heavy' : 'back' } : {}),
  }));
  const at = new Date(Date.now() - daysAgo * 86_400_000).toISOString();
  return logged({ id: `past-${daysAgo}`, loggedAt: at, finalizedAt: at, sets });
}

describe.each([['sets that carry their slot', true], ['sets logged before slots', false]])('%s', (_, tagged) => {
  it('offer the back-off slot its own weight', async () => {
    const host = await renderWorkout({ exercises: slots, logs: [logged(), past(4, tagged), past(8, tagged)] });
    const rows = setRows(host);
    expect(rows[0].weight.placeholder).toBe('100');
    expect(rows[3].weight.placeholder).toBe('80');
    const sections = host.querySelectorAll('.ex-section');
    expect(sections[1].textContent).not.toContain('100 kg');
    await click(rows[3].done);
    expect(currentSets()[0]).toMatchObject({ weightKg: 80, reps: 12, slotId: 'back' });
  });
});
