// v1.24 polish (#238 review): progress-photo capture for one date, shared by
// the Body page's quick button (today) and the log form (the entry's date).
// The flow is the one BodyMetricsPanel had since v1.2.1/v1.22:
//   - native: @capacitor/camera with a Uri result (v1.7 BUG-8), the date put
//     in PHOTO_DATE_KEY first, so a result restored after process death
//     (lib/restoredResult.ts, limelog#125) is saved under THIS date;
//   - web: a file input (take = capture="environment", pick = no capture);
//   - a full gallery asks before the oldest photo goes (limelog#126).
// Every save or delete fires 'limelog:photos-changed', so the gallery on the
// Body page refreshes whichever surface changed it.

import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Capacitor } from '@capacitor/core';
import { Camera as CapacitorCamera, CameraResultType, CameraSource } from '@capacitor/camera';
import { useConfirm } from '@/components/confirmContext';
import { PHOTO_DATE_KEY } from '@/lib/restoredResult';
import {
  savePhoto,
  savePhotoFromDataUrl,
  photoDataUrlFromWebPath,
  photoToEvict,
  getPhoto,
  deletePhoto,
  PhotoError,
  type ProgressPhoto,
} from '@/lib/progressPhotos';
import { formatDayKey } from '@/utils/helpers';

export const PHOTOS_CHANGED = 'limelog:photos-changed';
const changed = () => window.dispatchEvent(new Event(PHOTOS_CHANGED));

export function useProgressPhoto(date: string) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const [notice, setNotice] = useState<string | null>(null);
  const [photo, setPhoto] = useState<ProgressPhoto | null>(() => getPhoto(date));

  useEffect(() => {
    const read = () => setPhoto(getPhoto(date));
    read();
    window.addEventListener(PHOTOS_CHANGED, read);
    return () => window.removeEventListener(PHOTOS_CHANGED, read);
  }, [date]);

  const native = Capacitor.isNativePlatform();

  /** v1.22 (limelog#126): with the gallery full, say so BEFORE the camera opens. */
  const okToEvict = useCallback(async (): Promise<boolean> => {
    const oldest = photoToEvict(date);
    if (!oldest) return true;
    return confirm({
      title: t('body.photoFullTitle'),
      message: t('body.photoFullConfirm', { date: oldest }),
      confirmLabel: t('body.photoFullContinue'),
    });
  }, [date, confirm, t]);

  const evictedNotice = (n: number) => n > 0 && setNotice(t('body.photosEvicted', { count: n }));

  /** Native only: take with the camera, or pick from the gallery. */
  const captureNative = useCallback(async (from: 'camera' | 'gallery') => {
    setNotice(null);
    if (!(await okToEvict())) return;
    try {
      localStorage.setItem(PHOTO_DATE_KEY, date);
    } catch {
      /* without it a restored photo is saved for today */
    }
    try {
      const shot = await CapacitorCamera.getPhoto({
        quality: 72,
        width: 600,
        allowEditing: false,
        resultType: CameraResultType.Uri,
        source: from === 'camera' ? CameraSource.Camera : CameraSource.Photos,
        saveToGallery: false,
      });
      if (!shot.webPath) {
        setNotice(t('body.photoNoImage'));
        return;
      }
      const dataUrl = await photoDataUrlFromWebPath(shot.webPath);
      const { evicted } = await savePhotoFromDataUrl(date, dataUrl);
      changed();
      evictedNotice(evicted);
    } catch (err) {
      if (err instanceof PhotoError) { setNotice(err.message); return; }
      const msg = err instanceof Error ? err.message : String(err);
      if (/cancel/i.test(msg)) return;
      console.warn('[photos] capture failed:', msg);
      setNotice(t('body.photoSaveFailed'));
    } finally {
      try {
        localStorage.removeItem(PHOTO_DATE_KEY);
      } catch {
        /* nothing kept */
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, okToEvict, t]);

  /** Web: a file from an <input type="file">. */
  const saveFile = useCallback(async (file: File) => {
    setNotice(null);
    try {
      const { evicted } = await savePhoto(date, file);
      changed();
      evictedNotice(evicted);
    } catch (err) {
      setNotice(err instanceof PhotoError ? err.message : t('body.photoSaveFailed'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, t]);

  /** Delete a photo (this date's by default), asking first. */
  const remove = useCallback(async (which: string = date) => {
    if (!(await confirm({ message: t('body.deletePhotoConfirm', { date: formatDayKey(which) }) }))) return;
    try {
      deletePhoto(which);
    } catch (err) {
      setNotice(err instanceof PhotoError ? err.message : t('body.photoSaveFailed'));
    }
    changed();
  }, [date, confirm, t]);

  return { photo, notice, setNotice, native, okToEvict, captureNative, saveFile, remove };
}
