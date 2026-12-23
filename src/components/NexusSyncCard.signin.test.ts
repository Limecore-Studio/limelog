// @vitest-environment jsdom
// limelog#352: Settings > Account has no sign-up form of its own. It opens the
// sign-in screens, which also have "Forgot password" and the emailed code.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import i18n, { i18nReady } from '@/i18n';
import { ConfirmContext } from '@/components/confirmContext';
import { useNexusStore } from '@/store/nexusStore';
import { click, enter } from '@/test/renderWorkout';

const verifyOtp = vi.hoisted(() => vi.fn(async () => ({ error: null })));
vi.mock('@/lib/supabase', async (original) => ({
  ...(await original<typeof import('@/lib/supabase')>()),
  supabase: { auth: { verifyOtp, onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } },
}));

const { NexusSyncCard } = await import('./NexusSyncCard');
const { SignInRoute } = await import('./SignInRoute');
await import('@/i18n/settingsStrings'); // setx.*, which Settings loads

it('opens the sign-in screens, creates an account and returns', async () => {
  await i18nReady;
  await i18n.changeLanguage('en');
  window.matchMedia ??= (() => ({ matches: false })) as unknown as typeof window.matchMedia;
  const signUp = vi.fn(async () => ({ needsConfirmation: true }));
  useNexusStore.setState({ configured: true, userId: null, userEmail: null, signUp });
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(ConfirmContext.Provider, { value: async () => true },
      createElement(MemoryRouter, { initialEntries: ['/profile'] },
        createElement(Routes, null,
          createElement(Route, { path: '/profile', element: createElement(NexusSyncCard) }),
          createElement(Route, { path: '/signin', element: createElement(SignInRoute) })))));
  });
  const press = async (label: string) => {
    const found = [...host.querySelectorAll('button')].find((b) =>
      b.textContent!.trim() === label || b.getAttribute('aria-label') === label);
    expect(found, label).toBeTruthy();
    await click(found!);
  };
  const submit = () => click(host.querySelector('button[type="submit"]')!);

  expect(host.querySelector('input')).toBeNull();
  await press(i18n.t('setx.signInOrCreate'));
  // limelog#355 (LL-10): Back is the way out here, so there is no guest row.
  expect(host.textContent).not.toContain(i18n.t('auth.guest'));
  // The welcome screen's back button leads to Settings again.
  await press(i18n.t('si.back'));
  expect(host.querySelector('.nexus-card__header')).not.toBeNull();

  await press(i18n.t('setx.signInOrCreate'));
  await press(i18n.t('si.email'));
  await press(i18n.t('si.signIn'));
  expect(host.textContent).toContain(i18n.t('si.forgot'));
  await press(i18n.t('si.create'));
  await enter(host.querySelector('input[name="email"]')!, 'a@b.test');
  await enter(host.querySelector('input[name="password"]')!, 'Abcdefgh1234!x');
  await submit();
  expect(signUp).toHaveBeenCalled();
  await enter(host.querySelector('input[autocomplete="one-time-code"]')!, '12345678');
  await submit();
  expect(verifyOtp).toHaveBeenCalledWith({ email: 'a@b.test', token: '12345678', type: 'signup' });
  await act(async () => root.unmount());
});
