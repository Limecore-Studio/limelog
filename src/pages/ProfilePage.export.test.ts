// @vitest-environment jsdom
// 2.0.1: offline, the export called a signed-in user a guest.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import i18n, { i18nReady } from '@/i18n';
import { ConfirmContext } from '@/components/confirmContext';
import * as dataRights from '@/lib/dataRights';
import { ProfilePage } from './ProfilePage';

vi.mock('@/lib/dataRights', async (original) => ({
  ...(await original<typeof import('@/lib/dataRights')>()),
  sessionAccount: vi.fn(async () => ({ id: 'u1', email: 'a@example.test' })),
  downloadExport: vi.fn(async () => 'x.json'),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('exports for the account of the stored session', async () => {
  await i18nReady;
  await i18n.changeLanguage('en');
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(ConfirmContext.Provider, { value: async () => false },
      createElement(MemoryRouter, { initialEntries: ['/profile?view=data'] }, createElement(ProfilePage))));
  });
  const row = await vi.waitFor(() => {
    const el = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(i18n.t('settings.exportData')));
    expect(el).toBeDefined();
    return el!;
  });
  await act(async () => row.click());
  await vi.waitFor(() => expect(dataRights.downloadExport).toHaveBeenCalledWith({ id: 'u1', email: 'a@example.test' }));
  await act(async () => root.unmount());
});
