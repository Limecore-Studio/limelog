import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// v1.23 (limecore#136) — delete-account asks `v: 2`, reads `{ scheduled: true }`
// as a 7-day deletion (device still cleared and signed out), and the password
// re-check signs in again as the same account only.

const h = vi.hoisted(() => ({
  getSession: vi.fn(),
  invoke: vi.fn(),
  signIn: vi.fn(),
  signOut: vi.fn(async (_o?: unknown) => ({ error: null })),
  clearStored: vi.fn(async () => {}),
}));

vi.mock('@capacitor/preferences', () => ({ Preferences: { get: async () => ({ value: null }), set: async () => {}, remove: async () => {} } }));
vi.mock('./captcha', () => ({ withCaptcha: (run: (t: string | undefined) => unknown) => run(undefined) }));
vi.mock('./supabase', () => ({
  isNexusConfigured: true,
  readStoredSession: async () => null,
  clearStoredSession: h.clearStored,
  supabase: {
    auth: { getSession: h.getSession, signOut: h.signOut, signInWithPassword: h.signIn },
    functions: { invoke: h.invoke },
  },
}));

import { deleteAccount, reauthMethod, reauthWithPassword } from './dataRights';

function storage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
  };
}

const user = (providers: string[]) => ({ id: 'user-1', email: 'a@example.com', app_metadata: { providers } });
const session = (providers = ['email']) => ({ data: { session: { user: user(providers) } }, error: null });
let clearLocal: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.stubGlobal('localStorage', storage());
  for (const f of [h.getSession, h.invoke, h.signIn]) f.mockReset();
  h.signOut.mockClear();
  h.clearStored.mockClear();
  clearLocal = vi.fn(async () => {});
});
afterEach(() => vi.unstubAllGlobals());

describe('deleteAccount (limecore#136)', () => {
  it('sends confirm with v: 2', async () => {
    h.getSession.mockResolvedValue(session());
    h.invoke.mockResolvedValue({ data: { success: true }, error: null });
    expect(await deleteAccount({ clearLocal })).toEqual({ deleted: 'account' });
    expect(h.invoke).toHaveBeenCalledWith('delete-account', { body: { confirm: true, v: 2 } });
  });

  it('a scheduled answer still clears the device and signs out, and says scheduled', async () => {
    localStorage.setItem('limelog.dataOwner', 'user-1');
    h.getSession.mockResolvedValue(session());
    h.invoke.mockResolvedValue({ data: { success: true, scheduled: true }, error: null });
    expect(await deleteAccount({ clearLocal })).toEqual({ deleted: 'scheduled' });
    expect(h.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(h.clearStored).toHaveBeenCalled();
    expect(clearLocal).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('limelog.dataOwner')).toBeNull();
  });

  it('an answer from the old function (no body) reads as an immediate delete', async () => {
    h.getSession.mockResolvedValue(session());
    h.invoke.mockResolvedValue({ data: null, error: null });
    expect(await deleteAccount({ clearLocal })).toEqual({ deleted: 'account' });
  });
});

describe('reauthMethod', () => {
  it('password for an email account, none for Google only', async () => {
    h.getSession.mockResolvedValue(session(['email', 'google']));
    expect(await reauthMethod()).toBe('password');
    h.getSession.mockResolvedValue(session(['google']));
    expect(await reauthMethod()).toBe('none');
    h.getSession.mockResolvedValue({ data: { session: null }, error: null });
    expect(await reauthMethod()).toBe('none');
  });
});

describe('reauthWithPassword', () => {
  it('signs in again with the signed-in address', async () => {
    h.getSession.mockResolvedValue(session());
    h.signIn.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
    await reauthWithPassword('pw');
    expect(h.signIn).toHaveBeenCalledWith({ email: 'a@example.com', password: 'pw', options: { captchaToken: undefined } });
  });

  it('throws a wrong password', async () => {
    h.getSession.mockResolvedValue(session());
    h.signIn.mockResolvedValue({ data: { user: null }, error: { code: 'invalid_credentials', message: 'Invalid login credentials' } });
    await expect(reauthWithPassword('bad')).rejects.toMatchObject({ code: 'invalid_credentials' });
  });

  it('refuses when signed out', async () => {
    h.getSession.mockResolvedValue({ data: { session: null }, error: null });
    await expect(reauthWithPassword('pw')).rejects.toThrow('Not signed in');
    expect(h.signIn).not.toHaveBeenCalled();
  });
});
