// @vitest-environment jsdom
// Creating an account from Settings, when the address must be confirmed, asks
// for the emailed code.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import i18n, { i18nReady } from '@/i18n';
import { ConfirmContext } from '@/components/confirmContext';
import { useNexusStore } from '@/store/nexusStore';
import { click, enter } from '@/test/renderWorkout';

const verifyOtp = vi.hoisted(() => vi.fn(async () => ({ error: null })));
vi.mock('@/lib/supabase', async (original) => ({
  ...(await original<typeof import('@/lib/supabase')>()),
  supabase: { auth: { verifyOtp } },
}));

const { NexusSyncCard } = await import('./NexusSyncCard');

it('shows the code step and verifies the code', async () => {
  await i18nReady;
  await i18n.changeLanguage('en');
  const signUp = vi.fn(async () => ({ needsConfirmation: true }));
  useNexusStore.setState({ configured: true, userId: null, userEmail: null, signUp });
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(ConfirmContext.Provider, { value: async () => true }, createElement(NexusSyncCard)));
  });
  const submit = () => click(host.querySelector('button[type="submit"]')!);
  await click(host.querySelector('.nexus-card__toggle')!);
  expect(host.querySelector('a[href="https://limecore.dev/privacy"]')).not.toBeNull();
  expect(host.textContent).toContain(i18n.t('auth.ageNote'));
  await enter(host.querySelector('input[type="email"]')!, 'a@b.test');
  await enter(host.querySelector('input[type="password"]')!, 'Abcdefgh1234!x');
  await submit();
  expect(signUp).toHaveBeenCalled();
  const code = host.querySelector<HTMLInputElement>('input[name="code"]')!;
  expect(code).not.toBeNull();
  expect(host.textContent).toContain('a@b.test');
  await enter(code, '12345678');
  await submit();
  expect(verifyOtp).toHaveBeenCalledWith({ email: 'a@b.test', token: '12345678', type: 'signup' });
  await act(async () => root.unmount());
});
