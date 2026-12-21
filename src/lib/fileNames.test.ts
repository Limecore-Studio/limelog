// limelog#281, #282: saved files are named with the user's day, and the
// message after an interrupted save names no particular button.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/i18n/locales/en.json';

process.env.TZ = 'Europe/Helsinki';
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false }, registerPlugin: () => ({}) }));
const m = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => m.get(k) ?? null,
  setItem: (k: string, v: string) => void m.set(k, String(v)),
  removeItem: (k: string) => void m.delete(k),
});
vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} });
vi.stubGlobal('document', { createElement: () => ({ click() {}, remove() {} }), body: { appendChild() {} } });

const { savePhotoFromDataUrl, savePhotosZip } = await import('./progressPhotos');

beforeEach(() => {
  vi.useFakeTimers();
  // 00:30 on 20 December in Finland, still the 19th in UTC.
  vi.setSystemTime(new Date('2026-12-19T22:30:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('file names (limelog#281)', () => {
  it('the photo zip carries the local day', async () => {
    await savePhotoFromDataUrl('2026-12-01', `data:image/jpeg;base64,${btoa('x')}`);
    expect((await savePhotosZip())?.name).toBe('limelog-photos-2026-12-20.zip');
  });
});

describe('an interrupted save (limelog#282)', () => {
  it('does not send photo savers to the Export button', () => {
    expect(en.settings.exportInterrupted).not.toMatch(/export/i);
  });
});
