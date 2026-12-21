// limelog#276: the steps card needs the steps permission, not just any one.
import { describe, expect, it, vi } from 'vitest';

const getGrantedPermissions = vi.fn();
const requestPermissions = vi.fn();
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock('@devmaxime/capacitor-health-connect', () => ({ HealthConnect: { getGrantedPermissions, requestPermissions } }));

const { hasHealthPermissions, requestHealthPermissions } = await import('./healthConnect');

describe('health permission for the steps card', () => {
  it.each([
    [['SleepSession', 'RestingHeartRate'], false],
    [['ActiveCaloriesBurned'], false],
    [['Steps'], true],
    [['SleepSession', 'Steps'], true],
  ])('%j → %s', async (read, want) => {
    getGrantedPermissions.mockResolvedValue({ read, write: [] });
    requestPermissions.mockResolvedValue({ read, write: [] });
    expect(await hasHealthPermissions()).toBe(want);
    expect((await requestHealthPermissions()).ok).toBe(want);
  });
});
