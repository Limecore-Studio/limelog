import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { SetLog } from '@/types/logging';

// limelog#355 (LL-2) — a deleted set can be undone. Whatever the order of
// delete, Undo, going offline and restarting, the server ends with each set
// exactly once. The real store, live push, outbox and push; the Supabase
// client is a small stand-in that keeps rows.

type Row = Record<string, unknown>;
const server = vi.hoisted(() => ({ sets: new Map<string, Record<string, unknown>>() }));

vi.mock('@capacitor/preferences', () => ({ Preferences: { get: async () => ({ value: null }), set: async () => {}, remove: async () => {} } }));
vi.mock('@/lib/supabase', () => {
  const ok = { data: null, error: null };
  const deleteSets = () => {
    const f: { session?: unknown; keep?: string[] } = {};
    const chain = {
      eq: (_c: string, v: unknown) => ((f.session = v), chain),
      not: (_c: string, _op: string, list: string) => ((f.keep = list.slice(1, -1).split(',')), chain),
      then: (r: (v: unknown) => unknown) => {
        for (const [id, s] of server.sets) {
          if (s.session_id === f.session && !(f.keep ?? []).includes(id)) server.sets.delete(id);
        }
        return Promise.resolve(ok).then(r);
      },
    };
    return chain;
  };
  return {
    isNexusConfigured: true,
    supabase: {
      auth: { getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }) },
      from: (table: string) => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
        upsert: (rows: Row | Row[]) => {
          if (table === 'workout_sets') for (const r of rows as Row[]) server.sets.set(r.id as string, r);
          return Object.assign(Promise.resolve(ok), { select: async () => ({ data: [rows], error: null }) });
        },
        delete: deleteSets,
      }),
    },
  };
});
vi.mock('@/store/programStore', () => ({ useProgramStore: { getState: () => ({ exercises: [], activeProgram: null, programs: [], releaseEmptyStart: () => {} }) } }));
vi.mock('@/store/nexusStore', () => ({
  useNexusStore: { getState: () => ({ configured: true, syncEnabled: true, userId: 'user-1', refreshPendingCount: () => {}, setLastPushAt: () => {} }) },
}));

function storage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() { return m.size; },
  };
}
const online = (on: boolean) => vi.stubGlobal('navigator', { onLine: on });

/** A fresh process on the same device storage. */
async function launch() {
  vi.resetModules();
  const { useLogStore } = await import('./logStore');
  const outbox = await import('@/lib/outbox');
  const livePush = await import('@/lib/livePush');
  /** Let the debounced push fire, then, online, send all that is queued. */
  const settle = async () => {
    await vi.dynamicImportSettled();
    livePush.flush();
    if (!navigator.onLine) return;
    await vi.waitFor(async () => {
      await outbox.drain();
      expect(JSON.parse(localStorage.getItem('limelog-outbox') ?? '[]')).toEqual([]);
    });
  };
  return { store: () => useLogStore.getState(), settle };
}

/** The server's sets of the workout under test. */
let workout = '';
const onServer = () => [...server.sets.values()].filter((r) => r.session_id === workout).map((r) => `${r.weight_kg}x${r.reps}@${r.rpe}`).sort();
const ALL = ['100x5@7', '102.5x4@8', '105x3@9'];

async function threeSets() {
  const app = await launch();
  const log = app.store().startSession('t', 'p');
  workout = log.id;
  [[100, 5, 7], [102.5, 4, 8], [105, 3, 9]].forEach(([weightKg, reps, rpe], i) => {
    app.store().logSet(log.id, { exerciseId: 'sq', setNumber: i + 1, weightKg, reps, rpe, completed: true });
  });
  await app.settle();
  expect(onServer()).toEqual(ALL);
  const before = app.store().sessionLogs[0].sets;
  /** Delete the middle set, as the screen does; Undo is the returned function. */
  const remove = () => {
    const gone: SetLog = before[1];
    app.store().deleteSet(log.id, gone.id);
    return () => app.store().restoreSet(log.id, gone, 1);
  };
  return { ...app, logId: log.id, before, remove };
}

beforeEach(() => {
  vi.stubGlobal('localStorage', storage());
  localStorage.setItem('limelog.dataOwner', 'user-1');
  server.sets.clear();
  online(true);
});
afterEach(() => vi.unstubAllGlobals());

describe('undoing a deleted set', () => {
  it('puts the same set back at the same place, also after a restart', async () => {
    const app = await threeSets();
    app.remove()();
    expect(app.store().sessionLogs[0].sets).toEqual(app.before);
    const again = await launch();
    expect(again.store().sessionLogs[0].sets).toEqual(app.before);
  });

  it('online: each set once, whether or not the delete had gone up', async () => {
    const app = await threeSets();
    const undo = app.remove();
    await app.settle();
    expect(onServer()).toEqual(['100x5@7', '105x3@9']);
    undo();
    await app.settle();
    expect(onServer()).toEqual(ALL);
    app.remove()();
    await app.settle();
    expect(onServer()).toEqual(ALL);
  });

  it('a second Undo makes no second set', async () => {
    const app = await threeSets();
    const undo = app.remove();
    undo();
    undo();
    await app.settle();
    expect(app.store().sessionLogs[0].sets).toHaveLength(3);
    expect(onServer()).toEqual(ALL);
  });

  it('offline, then online: each set once', async () => {
    const app = await threeSets();
    online(false);
    const undo = app.remove();
    await app.settle();
    undo();
    await app.settle();
    online(true);
    await app.settle();
    expect(onServer()).toEqual(ALL);
  });

  it('offline, restarted before the network returns: each set once', async () => {
    const app = await threeSets();
    online(false);
    app.remove()();
    await app.settle();
    online(true);
    const again = await launch();
    await again.settle();
    expect(onServer()).toEqual(ALL);
    expect(again.store().sessionLogs[0].sets).toEqual(app.before);
  });

  it('a delete that is not undone stays deleted after a restart', async () => {
    const app = await threeSets();
    online(false);
    app.remove();
    await app.settle();
    online(true);
    const again = await launch();
    await again.settle();
    expect(onServer()).toEqual(['100x5@7', '105x3@9']);
  });

  it('does nothing for a workout finished meanwhile', async () => {
    const app = await threeSets();
    const undo = app.remove();
    app.store().finalizeSession(app.logId);
    undo();
    await app.settle();
    expect(app.store().sessionLogs[0].sets).toHaveLength(2);
    expect(onServer()).toEqual(['100x5@7', '105x3@9']);
  });
});
