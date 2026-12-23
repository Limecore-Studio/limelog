// The v2.0 policy change is announced once to someone who saw the v1.16 one.
import { expect, it, vi } from 'vitest';
import { acknowledgePolicy, policyNoticeDue } from './policyNotice';

const store = new Map<string, string>([['limelog-policy-seen', '2026-09-v1.16']]);
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
});

it('shows the note again, once', () => {
  expect(policyNoticeDue()).toBe(true);
  acknowledgePolicy();
  expect(policyNoticeDue()).toBe(false);
});
