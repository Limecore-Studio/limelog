import { describe, it, expect, beforeEach, vi } from 'vitest';

// limelog#297 — removing a mistaken record brings the real one back.

process.env.TZ = 'UTC';
const enqueue = vi.fn();
vi.mock('@/store/programStore', () => ({
  useProgramStore: { getState: () => ({ exercises: [{ id: 'sq', name: 'Squat' }], programs: [], releaseEmptyStart: () => {} }) },
}));
vi.mock('@/store/nexusStore', () => ({
  useNexusStore: { getState: () => ({ configured: true, syncEnabled: true, userId: 'u1', refreshPendingCount: () => {}, setLastPushAt: () => {} }) },
}));
vi.mock('@/lib/nexusSync', () => ({ mapSessionLogToNexus: () => ({}) }));
vi.mock('@/lib/outbox', () => ({ enqueue: (...a: unknown[]) => enqueue(...a), cancel: () => 0 }));

const m = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => m.get(k) ?? null,
  setItem: (k: string, v: string) => void m.set(k, String(v)),
  removeItem: (k: string) => void m.delete(k),
});
const { useLogStore } = await import('./logStore');
const store = () => useLogStore.getState();

/** A finished workout on the given day. */
function workout(day: number, weightKg: number): string {
  vi.setSystemTime(new Date(Date.UTC(2026, 11, day, 10)));
  const log = store().startSession('t', 'p');
  store().logSet(log.id, { exerciseId: 'sq', setNumber: 1, weightKg, reps: 5, rpe: null, completed: true });
  store().finalizeSession(log.id);
  return log.id;
}
const pushedPRs = () => enqueue.mock.calls.filter((c) => c[0] === 'upsert_exercise_pr').map((c) => [c[1].sessionId, c[1].weightKg]);

beforeEach(() => {
  vi.useFakeTimers();
  m.clear();
  useLogStore.setState({ sessionLogs: [], stallFlags: [], exercisePRs: [], lastCelebratedPRs: null });
  enqueue.mockClear();
});

describe('a mistaken record (limelog#297)', () => {
  it('undone and discarded: the next best workout holds the record', () => {
    const typo = workout(1, 1000);
    const real = workout(8, 100);
    store().unfinalizeSession(typo);
    enqueue.mockClear();
    store().discardSession(typo);
    expect(store().currentPRFor('sq')).toMatchObject({ weightKg: 100, sessionId: real });
    expect(pushedPRs()).toEqual([[real, 100]]);
  });

  it('corrected downwards and finished again: a later, better workout gets it', () => {
    const typo = workout(1, 1000);
    const real = workout(8, 100);
    store().unfinalizeSession(typo);
    store().updateSet(typo, store().sessionLogs.find((l) => l.id === typo)!.sets[0].id, { weightKg: 90 });
    store().finalizeSession(typo);
    expect(store().currentPRFor('sq')).toMatchObject({ weightKg: 100, sessionId: real });
  });
});
