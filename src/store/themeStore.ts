import { create } from 'zustand';
import { storage } from '@/utils/storage';
import type { ThemeId } from '@/types/theme';

// Re-exported so `ThemeId` stays importable from the store, which is where a
// theme-aware component would look for it first. The declaration moved to
// `@/types/theme` so `utils/storage.ts` can read it without importing a store;
// see that file for why the direction of that edge matters.
export type { ThemeId };

// v2 (LimeLog#258, limecore#141): every theme is free. There is no entitlement
// to check any more, so a stored choice is simply honoured.
export const THEME_IDS: ThemeId[] = ['lime', 'cast-iron'];

/**
 * The free theme is the ABSENCE of an override, not an override of its own:
 * with `[data-theme]` unset the app must render byte-identically to `main`,
 * and that is the paid theme's regression gate. So `lime` removes the
 * attribute rather than setting a third value.
 */
function apply(theme: ThemeId): void {
  const el = document.documentElement;
  if (theme === 'lime') delete el.dataset.theme;
  else el.dataset.theme = theme;
  applyChrome();
}

/**
 * Repoint the `theme-color` meta at whatever `--bg-base` now resolves to.
 *
 * Android tints the system bars from this. It was a hardcoded `#0d0f11` in
 * index.html — the free theme's base — so without this Cast Iron would paint
 * the whole app warm and leave a cold near-black strip along the top of the
 * screen, which reads as a rendering bug rather than a theme.
 *
 * Read from the cascade rather than a table in this file: the value then
 * comes from whichever stylesheet actually won, and a theme that changes its
 * base colour needs no edit here.
 */
function applyChrome(): void {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) return;
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg-base').trim();
  if (bg) meta.setAttribute('content', bg);
}

interface ThemeState {
  theme: ThemeId;
  setTheme: (theme: ThemeId) => void;
}

/**
 * The stored theme. Pure: reads storage, touches no DOM.
 *
 * ── Why this is separate from `bootstrapTheme` (v1.13 review) ───────────
 *
 * The store used to initialise `theme` by reading
 * `document.documentElement.dataset.theme`. Zustand's `create()` runs at
 * IMPORT time, and `main.tsx` imports this module in order to call
 * `bootstrapTheme()` — so the read happened before the attribute was set,
 * every time: the app was painted Cast Iron while the store said `lime`.
 *
 * Both the store and `bootstrapTheme` now derive from this one function, so
 * they agree no matter which runs first — the DOM is an output of the
 * resolution, never an input to it.
 */
function resolveStoredTheme(): ThemeId {
  try {
    const raw = storage.getTheme();
    if (raw === 'cast-iron' || raw === 'lime') return raw;
  } catch {
    /* storage unavailable — the default theme is the right fallback */
  }
  return 'lime';
}

/**
 * Reads the stored theme and applies it to <html>. Call from `src/main.tsx`
 * BEFORE ReactDOM.render — doing it in an effect paints lime for a frame and
 * then flips, which is very visible on a cold Android start.
 */
export function bootstrapTheme(): ThemeId {
  const theme = resolveStoredTheme();
  apply(theme);
  return theme;
}

export const useThemeStore = create<ThemeState>((set) => ({
  theme: resolveStoredTheme(),

  setTheme: (theme) => {
    apply(theme);
    try {
      storage.setTheme(theme);
    } catch {
      /* the choice just won't survive a relaunch */
    }
    set({ theme });
  },
}));
