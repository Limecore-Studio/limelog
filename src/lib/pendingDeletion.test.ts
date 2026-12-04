import { describe, it, expect, beforeEach, vi } from 'vitest';

// v1.23 (limecore#136) — the pending-deletion row: read failures (the table
// not deployed yet, offline, RLS) are "none"; Cancel deletes the own row.

const h = vi.hoisted(() => ({
  result: { data: null as unknown, error: null as unknown },
  del: { error: null as unknown },
  calls: [] as string[],
  throwOnRead: false,
}));

vi.mock('./supabase', () => ({
  isNexusConfigured: true,
  supabase: {
    from: (table: string) => {
      h.calls.push(`from:${table}`);
      return {
        select: (cols: string) => {
          h.calls.push(`select:${cols}`);
          return {
            eq: (col: string, v: string) => {
              h.calls.push(`eq:${col}=${v}`);
              return {
                maybeSingle: async () => {
                  if (h.throwOnRead) throw new Error('Failed to fetch');
                  return h.result;
                },
              };
            },
          };
        },
        delete: () => ({
          eq: async (col: string, v: string) => {
            h.calls.push(`delete:${col}=${v}`);
            return h.del;
          },
        }),
      };
    },
  },
}));

import { readPendingDeletion, cancelPendingDeletion, formatEraseDate } from './pendingDeletion';

beforeEach(() => {
  h.result = { data: null, error: null };
  h.del = { error: null };
  h.calls = [];
  h.throwOnRead = false;
});

describe('readPendingDeletion', () => {
  it('returns the own row', async () => {
    h.result = { data: { erase_after: '2026-12-11T08:00:00Z' }, error: null };
    expect(await readPendingDeletion('user-1')).toEqual({ eraseAfter: '2026-12-11T08:00:00Z' });
    expect(h.calls).toEqual(['from:pending_deletions', 'select:erase_after', 'eq:user_id=user-1']);
  });

  it('no row is none', async () => {
    expect(await readPendingDeletion('user-1')).toBeNull();
  });

  it('a missing table is none', async () => {
    h.result = { data: null, error: { code: 'PGRST205', message: "Could not find the table 'public.pending_deletions'" } };
    expect(await readPendingDeletion('user-1')).toBeNull();
  });

  it('a thrown network error is none', async () => {
    h.throwOnRead = true;
    expect(await readPendingDeletion('user-1')).toBeNull();
  });

  it('no user asks nothing', async () => {
    expect(await readPendingDeletion('')).toBeNull();
    expect(h.calls).toEqual([]);
  });
});

describe('cancelPendingDeletion', () => {
  it('deletes the own row', async () => {
    await cancelPendingDeletion('user-1');
    expect(h.calls).toEqual(['from:pending_deletions', 'delete:user_id=user-1']);
  });

  it('throws when the server refuses, so the banner stays', async () => {
    h.del = { error: { message: 'permission denied' } };
    await expect(cancelPendingDeletion('user-1')).rejects.toThrow('permission denied');
  });
});

describe('formatEraseDate', () => {
  it('formats a timestamp, and gives null for none or junk', () => {
    expect(formatEraseDate('2026-12-11T08:00:00Z', 'en')).toMatch(/2026/);
    expect(formatEraseDate(undefined, 'en')).toBeNull();
    expect(formatEraseDate('not a date', 'en')).toBeNull();
  });
});
