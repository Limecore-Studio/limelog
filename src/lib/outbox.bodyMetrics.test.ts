// limelog#294: a body-entry delete that kept failing is moved to the back of
// the queue; a later save of the same day must not be erased by it. The real
// store, outbox and push, over a stand-in server with one body_metrics table.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown>;
const server = vi.hoisted(() => ({ rows: new Map<string, Row>(), failDeletes: false }));

vi.mock('@capacitor/preferences', () => ({ Preferences: { get: async () => ({ value: null }), set: async () => {}, remove: async () => {} } }));
vi.mock('./accountOwner', () => ({ readOwner: () => 'user-1' }));
vi.mock('./supabase', () => ({
  isNexusConfigured: true,
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }) },
    from: () => ({
      update: (fields: Row) => {
        let date = '';
        const chain = {
          eq: (col: string, v: string) => ((date = col === 'date' ? v : date), chain),
          select: async () => {
            const row = server.rows.get(date);
            if (row) Object.assign(row, fields);
            return { data: row ? [row] : [], error: null };
          },
        };
        return chain;
      },
      upsert: async (row: Row) => {
        if (!server.rows.has(row.date as string)) server.rows.set(row.date as string, { ...row });
        return { error: null };
      },
      insert: async (row: Row) => ((server.rows.set(row.date as string, { ...row })), { error: null }),
      delete: () => {
        let date = '';
        const chain = {
          eq: (col: string, v: string) => ((date = col === 'date' ? v : date), chain),
          then: (done: (v: unknown) => unknown) => {
            if (server.failDeletes) return Promise.resolve({ error: new Error('500') }).then(done);
            server.rows.delete(date);
            return Promise.resolve({ error: null }).then(done);
          },
        };
        return chain;
      },
    }),
  },
}));

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
});

const { useBodyMetricsStore } = await import('@/store/bodyMetricsStore');
const { drain } = await import('./outbox');

const DATE = '2026-12-01';
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); };
const pending = () => JSON.parse(store.get('wt_nexus_outbox') ?? '[]') as Array<{ kind: string; attempts: number }>;

beforeEach(() => { store.clear(); server.rows.clear(); server.failDeletes = false; useBodyMetricsStore.setState({ metrics: [] }); });

describe('a day deleted and logged again', () => {
  it('keeps the new entry when the delete had been failing', async () => {
    const { addOrUpdate, remove } = useBodyMetricsStore.getState();
    const old = addOrUpdate({ date: DATE, weightKg: 80, waistCm: 90 });
    await settle();
    server.failDeletes = true;
    remove(old.id);
    await settle();
    for (let i = 0; i < 6; i++) { await drain(); await settle(); }
    // Logged again while the delete still fails: it moves behind the save.
    addOrUpdate({ date: DATE, weightKg: 79 });
    await settle();
    await drain();
    await settle();
    server.failDeletes = false;
    for (let i = 0; i < 3; i++) { await drain(); await settle(); }
    expect(pending()).toEqual([]);
    expect(server.rows.get(DATE)).toMatchObject({ weight_kg: 79 });
    // Nothing of the deleted entry survives on the server.
    expect(server.rows.get(DATE)!.waist_cm ?? null).toBeNull();
  });
});
