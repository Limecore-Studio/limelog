// limecore#147 — a password reset that has not set the new password yet.
//
// Proving the mailbox, by typed code or by the link in the email, creates a
// real session, and this app opens for any session. Without this flag the user
// would be let in with the password they could not remember still in place, and
// be locked out again on the next device. While it is set, App.tsx shows
// SetPasswordScreen instead of the app. (StudyDesk: lib/passwordRecovery.js.)
//
// limelog#352: localStorage, so that it is still asked after Android has closed
// the app in the middle of the flow. It ends when the password is set, at a
// sign-out, or when the sign-in screens open with nobody signed in. Only the
// flag is stored, never the password or the code.
import { supabase } from '@/lib/supabase';

const KEY = 'limelog-password-recovery';
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}
let pending = read();

function set(next: boolean): void {
  if (next === pending) return;
  pending = next;
  try {
    if (next) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {
    /* `pending` still carries the flow through this page */
  }
  listeners.forEach((l) => l());
}

export const isRecoveryPending = () => pending;
export const beginRecovery = () => set(true);
export const endRecovery = () => set(false);

/** For useSyncExternalStore. */
export function subscribeRecovery(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

// At module scope, before nexusStore's own listener: auth-js reports a redeemed
// recovery link as PASSWORD_RECOVERY, and the flag must be up before the store
// shows that session to App. A sign-out ends the flow.
supabase.auth.onAuthStateChange((event) => {
  if (event === 'PASSWORD_RECOVERY') beginRecovery();
  else if (event === 'SIGNED_OUT') endRecovery();
});
