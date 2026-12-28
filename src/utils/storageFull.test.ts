import { afterEach, expect, it, vi } from 'vitest';
import { onStorageFull, reportWriteFailure } from './storage';

const full = () => new DOMException('full', 'QuotaExceededError');

afterEach(() => { onStorageFull(null); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("shows the app's own notice once it is up, not the browser's alert", () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const alert = vi.fn();
  vi.stubGlobal('alert', alert);
  const notice = vi.fn();
  onStorageFull(notice);
  reportWriteFailure('k', full());
  expect(notice).toHaveBeenCalledTimes(1);
  expect(alert).not.toHaveBeenCalled();
  onStorageFull(null);
  reportWriteFailure('k', full());
  expect(alert).toHaveBeenCalledTimes(1);
});
