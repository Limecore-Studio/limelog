import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
vi.hoisted(() => {
  const m = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() { return m.size; },
  };
});

import { unitSystemFor } from '@/types/bodyMetrics';
import { useUserStore } from '@/store/userStore';
import { useBodyMetricsStore } from '@/store/bodyMetricsStore';

// v1.24 (limelog#229): one Units setting. Body's own toggle is gone and its
// stored `prefs.unitSystem` no longer decides anything.
describe('one Units setting (limelog#229)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('maps the training unit to the body unit system', () => {
    expect(unitSystemFor('kg')).toBe('metric');
    expect(unitSystemFor('lb')).toBe('imperial');
  });

  it('follows Settings even when an old Body preference disagrees', () => {
    // The bug: Settings said lb while Body, from its own stored toggle, said kg.
    useBodyMetricsStore.setState({ prefs: { ...useBodyMetricsStore.getState().prefs, unitSystem: 'metric' } });
    useUserStore.getState().setUnit('lb');
    expect(unitSystemFor(useUserStore.getState().profile.unitPreference)).toBe('imperial');
    useUserStore.getState().setUnit('kg');
    expect(unitSystemFor(useUserStore.getState().profile.unitPreference)).toBe('metric');
  });

  it('no screen reads the old Body toggle any more', () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const f = join(dir, e.name);
        if (e.isDirectory()) walk(f);
        else if (/\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) && /prefs\.unitSystem|unitSystem:\s*'(metric|imperial)'\s*}\)/.test(readFileSync(f, 'utf8'))) offenders.push(f);
      }
    };
    walk('src');
    expect(offenders).toEqual([]);
  });
});
