// @vitest-environment jsdom
// limelog#352: a reset survives Android closing the app, and an expired reset
// link is named after a restart.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeAll, expect, it, vi } from 'vitest';
import i18n, { i18nReady } from '@/i18n';
import { ConfirmContext } from '@/components/confirmContext';

const link = vi.hoisted(() => ({ open: null as null | ((e: { url: string }) => Promise<void>) }));
vi.mock('@capacitor/core', async (original) => {
  const core = await original<typeof import('@capacitor/core')>();
  return { ...core, Capacitor: { ...core.Capacitor, isNativePlatform: () => true } };
});
vi.mock('@capacitor/app', () => ({
  App: {
    addListener: async (name: string, fn: (e: { url: string }) => Promise<void>) => {
      if (name === 'appUrlOpen') link.open = fn;
      return { remove: async () => {} };
    },
  },
}));
vi.mock('@capacitor/browser', () => ({ Browser: { open: async () => {}, close: async () => {} } }));
vi.mock('@/lib/supabase', async (original) => ({
  ...(await original<typeof import('@/lib/supabase')>()),
  supabase: { auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } },
}));

// Left by the process Android closed.
localStorage.setItem('limelog-password-recovery', '1');
const recovery = await import('@/lib/passwordRecovery');
const { useNexusStore } = await import('@/store/nexusStore');
const { initOAuthDeepLinkListener } = await import('@/lib/oauth');
const { FirstLaunchAuth } = await import('./FirstLaunchAuth');

beforeAll(async () => {
  await i18nReady;
  await i18n.changeLanguage('en');
  window.matchMedia ??= (() => ({ matches: false })) as unknown as typeof window.matchMedia;
});

async function welcome(): Promise<string> {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(ConfirmContext.Provider, { value: async () => true },
      createElement(FirstLaunchAuth, { onContinue: () => {} })));
  });
  const text = host.textContent!;
  await act(async () => root.unmount());
  host.remove();
  return text;
}

it('still asks for the new password after a restart', () => {
  expect(recovery.isRecoveryPending()).toBe(true);
});

// These screens can show while a stored session is unverified: at /signin, and
// at the start when the local data is held.
it('keeps the reset while the session cannot be verified', async () => {
  useNexusStore.setState({ userId: null, sessionUnverified: true });
  await welcome();
  expect(recovery.isRecoveryPending()).toBe(true);
  useNexusStore.setState({ sessionUnverified: false });
});

it('drops an open reset when the sign-in screens show with nobody signed in', async () => {
  await welcome();
  expect(recovery.isRecoveryPending()).toBe(false);
  expect(localStorage.getItem('limelog-password-recovery')).toBeNull();
});

it('names an expired link that opened the app, and says nothing for a cancelled sign-in', async () => {
  initOAuthDeepLinkListener();
  const back = 'com.limecore.workouttracker://auth/callback';
  await link.open!({ url: `${back}?error=access_denied` });
  expect(await welcome()).not.toContain(i18n.t('si.errLink'));
  await link.open!({ url: `${back}?error=access_denied&error_code=otp_expired&error_description=x` });
  expect(await welcome()).toContain(i18n.t('si.errLink'));
});
