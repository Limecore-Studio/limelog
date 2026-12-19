import { describe, it, expect, vi, beforeEach } from 'vitest';

// v2 (LimeLog#258): every theme is free. A device that cached a supporter
// entitlement keeps its chosen theme after updating; one that never paid can
// pick every theme.

const h = vi.hoisted(() => ({ saved: 'cast-iron' as string, applied: [] as string[] }));
vi.mock('@/utils/storage', () => ({
  storage: { getTheme: () => h.saved, setTheme: (t: string) => { h.saved = t; } },
}));
vi.stubGlobal('document', {
  documentElement: { dataset: {} as Record<string, string>, classList: { add() {}, remove() {}, toggle() {} }, style: {} },
  querySelector: () => null,
});
vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));

const { useThemeStore, bootstrapTheme, THEME_IDS } = await import('./themeStore');

beforeEach(() => {
  h.saved = 'cast-iron';
  useThemeStore.setState({ theme: 'lime' });
});

describe('themes are free for everyone', () => {
  it('a stored Cast Iron choice is honoured with no entitlement anywhere', () => {
    expect(bootstrapTheme()).toBe('cast-iron');
  });

  it('every theme can be picked and is saved', () => {
    for (const id of THEME_IDS) {
      useThemeStore.getState().setTheme(id);
      expect(useThemeStore.getState().theme).toBe(id);
      expect(h.saved).toBe(id);
    }
  });

  it('falls back to lime for an unknown stored value', () => {
    h.saved = 'neon';
    expect(bootstrapTheme()).toBe('lime');
  });
});
