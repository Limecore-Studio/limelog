import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// limelog#345 — a guest's workout in progress is queued for upload like anyone's.
// Discard cancelled it only when signed in, so signing in later (keeping the
// guest data) uploaded a workout the user had thrown away. Real log store and
// real queue; nothing can be sent.

const who = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock('@capacitor/preferences', () => ({ Preferences: { get: async () => ({ value: null }), set: async () => {}, remove: async () => {} } }));
vi.mock('@/lib/supabase', () => ({ isNexusConfigured: false, supabase: null }));
vi.mock('@/store/programStore', () => ({ useProgramStore: { getState: () => ({ exercises: [], activeProgram: null, programs: [], releaseEmptyStart: () => {} }) } }));
vi.mock('@/store/nexusStore', () => ({
  useNexusStore: { getState: () => ({ configured: true, syncEnabled: true, userId: who.userId, refreshPendingCount: () => {}, setLastPushAt: () => {} }) },
}));

function storage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
  };
}
vi.stubGlobal('localStorage', storage());
const { useLogStore } = await import('./logStore');
await import('@/lib/livePush');
const { getStatus, cancel } = await import('@/lib/outbox');

const store = () => useLogStore.getState();

/** The kinds and workouts waiting to be sent. */
function queued(): string[] {
  const found: string[] = [];
  for (const kind of ['upsert_workout_session', 'delete_workout_session'] as const) {
    // Matching nothing: cancel() is the queue's own way to look at each payload.
    cancel(kind, (p) => { found.push(`${kind} ${'sessionId' in p ? p.sessionId : p.id}`); return false; });
  }
  return found;
}

async function tickASet(): Promise<string> {
  const log = store().startSession('t', 'p');
  store().logSet(log.id, { exerciseId: 'sq', setNumber: 1, weightKg: 100, reps: 5, rpe: null, completed: true });
  await vi.dynamicImportSettled();
  vi.advanceTimersByTime(300);
  return log.id;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('localStorage', storage());
  who.userId = null;
  useLogStore.setState({ sessionLogs: [], stallFlags: [], exercisePRs: [] });
});
afterEach(() => vi.useRealTimers());

describe('discarding a workout', () => {
  it('as a guest, cancels its queued upload and queues nothing', async () => {
    const id = await tickASet();
    expect(queued()).toEqual([`upsert_workout_session ${id}`]);
    store().discardSession(id);
    expect(queued()).toEqual([]);
    expect(getStatus().pending).toBe(0);
  });

  it('as a guest, after Finish and Undo, leaves nothing to upload', async () => {
    const id = await tickASet();
    store().finalizeSession(id);
    store().unfinalizeSession(id);
    store().discardSession(id);
    expect(getStatus().pending).toBe(0);
  });

  it('as a guest, leaves the other workouts queued', async () => {
    const kept = await tickASet();
    store().finalizeSession(kept);
    const id = await tickASet();
    store().discardSession(id);
    expect(queued()).toEqual([`upsert_workout_session ${kept}`]);
  });

  it('signed in, replaces the queued upload with the delete', async () => {
    who.userId = 'u1';
    const id = await tickASet();
    store().discardSession(id);
    expect(queued()).toEqual([`delete_workout_session ${id}`]);
  });
});
