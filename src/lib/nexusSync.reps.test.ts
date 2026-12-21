// limelog#295: a fraction already queued must not block the queue.
import { expect, it, vi } from 'vitest';

type Row = Record<string, unknown>;
const written = vi.hoisted(() => [] as Array<{ table: string; rows: Row[] }>);

vi.mock('./supabase', () => ({
  isNexusConfigured: true,
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }) },
    from: (table: string) => ({
      upsert: (rows: Row | Row[]) => {
        const list = Array.isArray(rows) ? rows : [rows];
        // As Postgres does for an integer column.
        const bad = list.some((r) => typeof r.reps === 'number' && !Number.isInteger(r.reps));
        written.push({ table, rows: list });
        const result = { data: list, error: bad ? { code: '22P02', message: 'invalid input syntax for type integer' } : null };
        return Object.assign(Promise.resolve(result), { select: async () => result });
      },
      delete: () => {
        const chain = { eq: () => chain, not: () => chain, then: (r: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(r) };
        return chain;
      },
    }),
  },
}));

const { pushWorkoutToNexus, pushExercisePRToNexus } = await import('./nexusPush');

it('sends whole reps for a workout and a record queued with fractions', async () => {
  await pushWorkoutToNexus(
    { sessionId: 'log-1', sessionType: 'Day A', date: '2026-12-01', sets: [{ exercise: 'Back Squat', weightKg: 100, reps: 8.5 }] },
    'user-1',
  );
  await pushExercisePRToNexus(
    { id: 'pr-1', exerciseId: 'ex', exerciseName: 'Back Squat', weightKg: 100, reps: 8.5, oneRepMaxKg: 124, sessionId: 'log-1', date: '2026-12-01' },
    'user-1',
  );
  const reps = written.filter((w) => w.table !== 'workout_sessions').flatMap((w) => w.rows.map((r) => r.reps));
  expect(reps).toEqual([8, 8]);
});
