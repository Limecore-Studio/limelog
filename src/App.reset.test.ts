// @vitest-environment jsdom
// limelog#352: while the stored session is still being restored, the app shows
// its splash, so no sign-in screen can drop an open reset.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeAll, expect, it, vi } from 'vitest';
import i18n, { i18nReady } from '@/i18n';
import { ConfirmContext } from '@/components/confirmContext';

vi.mock('@/lib/supabase', async (original) => ({
  ...(await original<typeof import('@/lib/supabase')>()),
  isNexusConfigured: true,
  supabase: { auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } },
}));
const screens = vi.hoisted(() => ({ signIn: vi.fn(() => null) }));
vi.mock('@/components/FirstLaunchAuth', () => ({ FirstLaunchAuth: screens.signIn }));

localStorage.setItem('limelog-password-recovery', '1');
window.history.replaceState({}, '', '/signin');
const recovery = await import('@/lib/passwordRecovery');
const { useNexusStore } = await import('@/store/nexusStore');
const { default: App } = await import('./App');

beforeAll(async () => {
  await i18nReady;
  await i18n.changeLanguage('en');
  window.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
});

it('shows no sign-in screen before the stored session is restored', async () => {
  let restored = () => {};
  const init = vi.fn(() => new Promise<void>((done) => { restored = done; }));
  useNexusStore.setState({ init, userId: null, sessionUnverified: false });
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(ConfirmContext.Provider, { value: async () => true }, createElement(App)));
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
  expect(init).toHaveBeenCalled();
  expect(host.textContent).toContain(i18n.t('common.loading'));
  expect(screens.signIn).not.toHaveBeenCalled();
  expect(recovery.isRecoveryPending()).toBe(true);
  // Once restored with nobody signed in, the screens do show: the check above
  // is not passing for want of a way to get there.
  await act(async () => { restored(); await new Promise((r) => setTimeout(r, 50)); });
  expect(screens.signIn).toHaveBeenCalled();
  await act(async () => root.unmount());
});
