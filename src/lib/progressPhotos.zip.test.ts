import { describe, it, expect, beforeEach, vi } from 'vitest';

// v2 (limelog#162) — every photo in one zip, one JPEG per day.

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false }, registerPlugin: () => ({}) }));

function storage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
  };
}
const h = vi.hoisted(() => ({ blobs: [] as Blob[], downloads: [] as string[] }));
vi.stubGlobal('localStorage', storage());
vi.stubGlobal('URL', { createObjectURL: (b: Blob) => (h.blobs.push(b), 'blob:x'), revokeObjectURL: () => {} });
vi.stubGlobal('document', {
  createElement: () => ({ click() { h.downloads.push(this.download); }, remove() {}, download: '', href: '' }),
  body: { appendChild() {} },
});
const { savePhotoFromDataUrl, savePhotosZip } = await import('./progressPhotos');

const jpeg = (s: string) => `data:image/jpeg;base64,${btoa(s)}`;

beforeEach(() => {
  vi.stubGlobal('localStorage', storage());
  h.blobs.length = 0;
  h.downloads.length = 0;
});

describe('savePhotosZip', () => {
  it('returns null with no photos and starts no download', async () => {
    expect(await savePhotosZip()).toBeNull();
    expect(h.downloads).toHaveLength(0);
  });

  it('zips every photo as limelog-photo-<date>.jpg with its bytes intact', async () => {
    await savePhotoFromDataUrl('2026-11-01', jpeg('first-image'));
    await savePhotoFromDataUrl('2026-12-01', jpeg('second'));
    const res = await savePhotosZip();
    expect(res?.count).toBe(2);
    expect(res?.name).toMatch(/^limelog-photos-\d{4}-\d{2}-\d{2}\.zip$/);
    expect(h.downloads).toEqual([res?.name]);
    const zip = new Uint8Array(await h.blobs[0].arrayBuffer());
    const text = new TextDecoder('latin1').decode(zip);
    expect(text).toContain('limelog-photo-2026-11-01.jpg');
    expect(text).toContain('limelog-photo-2026-12-01.jpg');
    expect(text).toContain('first-image');
    expect(text).toContain('second');
  });
});
