// limelog#292, #293: what a clear and a delete send upstream.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const enqueue = vi.fn();
const cancel = vi.fn();
let owner: string | null = 'user-1';
vi.mock('@/lib/outbox', () => ({ enqueue, cancel }));
vi.mock('@/lib/accountOwner', () => ({ readOwner: () => owner }));

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
});

const { useBodyMetricsStore } = await import('./bodyMetricsStore');
const { writeSyncEnabled } = await import('@/lib/syncSetting');

const log = () => useBodyMetricsStore.getState().addOrUpdate({ date: '2026-12-01', weightKg: 80, waistCm: 90 });

beforeEach(() => {
  store.clear();
  owner = 'user-1';
  useBodyMetricsStore.setState({ metrics: [] });
  enqueue.mockClear();
  cancel.mockClear();
});

describe('clearing a field', () => {
  it('sends null for it, and nothing for a field left alone', () => {
    log();
    useBodyMetricsStore.getState().addOrUpdate({ date: '2026-12-01', waistCm: null });
    const sent = enqueue.mock.calls[1][1];
    expect(sent.waistCm).toBeNull();
    expect(sent.weightKg).toBe(80);
    expect(sent.chestCm).toBeUndefined();
  });
});

describe('deleting an entry', () => {
  it('is queued with sync off, and drops the save still queued (#293)', () => {
    const row = log();
    writeSyncEnabled(false);
    enqueue.mockClear();
    useBodyMetricsStore.getState().remove(row.id);
    expect(enqueue).toHaveBeenCalledWith('delete_body_metric', { id: row.id, date: '2026-12-01' });
    expect(cancel).toHaveBeenCalledWith('upsert_body_metric', expect.any(Function));
  });

  it('queues nothing for a guest', () => {
    owner = null;
    const row = log();
    enqueue.mockClear();
    useBodyMetricsStore.getState().remove(row.id);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("drops a guest's queued save, so signing in does not upload it", () => {
    owner = null;
    const row = log();
    useBodyMetricsStore.getState().remove(row.id);
    expect(cancel).toHaveBeenCalledWith('upsert_body_metric', expect.any(Function));
  });
});
