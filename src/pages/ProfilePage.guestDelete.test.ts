// @vitest-environment jsdom
// A guest has no account: the delete confirm says the device is erased, not
// that there are 7 days to cancel.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import i18n, { i18nReady } from '@/i18n';
import { ConfirmContext, type ConfirmOptions } from '@/components/confirmContext';
import { useNexusStore } from '@/store/nexusStore';
import { ProfilePage } from './ProfilePage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('asks a guest once, about this device only', async () => {
  await i18nReady;
  await i18n.changeLanguage('en');
  useNexusStore.setState({ userId: null });
  const confirm = vi.fn(async (_: ConfirmOptions) => false);
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(ConfirmContext.Provider, { value: confirm },
      createElement(MemoryRouter, { initialEntries: ['/profile?view=data'] }, createElement(ProfilePage))));
  });
  const row = await vi.waitFor(() => {
    const el = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(i18n.t('settings.deleteAccount')));
    expect(el).toBeDefined();
    return el!;
  });
  await act(async () => row.click());
  await vi.waitFor(() => expect(confirm).toHaveBeenCalled());
  expect(confirm.mock.calls[0][0].message).toBe(i18n.t('guestData.removeBody'));
  await act(async () => root.unmount());
});
