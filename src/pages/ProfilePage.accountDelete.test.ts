// @vitest-environment jsdom
// limelog#355 (LL-14): an account holder gets a page saying what goes, with the
// export on it, and then one question.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import i18n, { i18nReady } from '@/i18n';
import { ConfirmContext, type ConfirmOptions } from '@/components/confirmContext';
import { useNexusStore } from '@/store/nexusStore';
import { click } from '@/test/renderWorkout';

vi.mock('@/lib/supabase', async (original) => ({
  ...(await original<typeof import('@/lib/supabase')>()),
  isNexusConfigured: true,
}));
const deleteAccount = vi.hoisted(() => vi.fn());
vi.mock('@/lib/dataRights', () => ({ deleteAccount, downloadExport: vi.fn(), wipeAllLocalData: vi.fn() }));

const { ProfilePage } = await import('./ProfilePage');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('shows the delete page first, then asks once', async () => {
  await i18nReady;
  await i18n.changeLanguage('en');
  useNexusStore.setState({ userId: 'u', userEmail: 'a@b.test' });
  const confirm = vi.fn(async (_: ConfirmOptions) => false);
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(ConfirmContext.Provider, { value: confirm },
      createElement(MemoryRouter, { initialEntries: ['/profile?view=data'] }, createElement(ProfilePage))));
  });
  const button = (key: string) => vi.waitFor(async () => {
    await act(async () => {});
    const el = [...host.querySelectorAll('button')].find((b) => b.textContent === i18n.t(key));
    expect(el, key).toBeDefined();
    return el!;
  });
  await click(await button('settings.deleteAccount'));
  await button('setx.exportFirst');
  expect(confirm).not.toHaveBeenCalled();
  expect(host.textContent).toContain(i18n.t('setx.deletePageBody'));

  await click(await button('settings.deleteAccount'));
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(confirm.mock.calls[0][0]).toMatchObject({
    title: 'Delete your account?',
    message: 'Your data in StudyDesk, Nexus and LimeLog is erased after 7 days. To cancel, sign in within that time and tap “Cancel deletion”.',
    confirmLabel: 'Delete',
  });
  expect(deleteAccount).not.toHaveBeenCalled();
  await act(async () => root.unmount());
});
