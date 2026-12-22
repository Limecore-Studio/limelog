// v1.16 (limecore#16, NCC#50) — "the privacy policy changed", shown once.
//
// The policy's own "Changes" section promises that a material change is
// announced in the app. v2.0's change: with the user's permission, the Body
// page reads last night's sleep and resting heart rate from Health Connect,
// on the device only. (v1.16 announced error reports and the F-Droid update
// check.) The note is for people who were already using LimeLog under the old
// text; someone installing now meets the new policy at sign-up, so a fresh
// install is marked as having seen it.
//
// Bump POLICY_VERSION only for a material change, and announce it once.
import { isOnboarded } from './onboarding';

export const POLICY_VERSION = '2026-12-v2.0';
// v1.17 (limecore#32): moved off GitHub Pages. Not a material change, so the
// version stays; the old Pages URL is a permanent stub pointing here.
export const POLICY_URL = 'https://limecore.dev/privacy';
const KEY = 'limelog-policy-seen';

/** Called from main.tsx before onboarding can run: a device that has never
 *  onboarded is a fresh install, so it starts on the current policy. */
export function notePolicyBaseline(): void {
  try {
    if (!isOnboarded() && localStorage.getItem(KEY) == null) localStorage.setItem(KEY, POLICY_VERSION);
  } catch {
    /* no storage: the note simply shows, which errs on the side of telling */
  }
}

export function policyNoticeDue(): boolean {
  try {
    return localStorage.getItem(KEY) !== POLICY_VERSION;
  } catch {
    return false;
  }
}

export function acknowledgePolicy(): void {
  try {
    localStorage.setItem(KEY, POLICY_VERSION);
  } catch {
    /* best effort */
  }
}
