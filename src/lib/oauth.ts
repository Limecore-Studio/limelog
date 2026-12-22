import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { App } from '@capacitor/app';
import { supabase } from './supabase';

const NATIVE_REDIRECT = 'com.limecore.workouttracker://auth/callback';

/** Where Supabase sends the browser back to: this app's own link, or the page. */
export function oauthRedirect(): string {
  return isNative() ? NATIVE_REDIRECT : webRedirect();
}

function webRedirect(): string {
  return `${window.location.origin}${window.location.pathname}`;
}

function isNative(): boolean {
  return Capacitor.isNativePlatform();
}

/** Fired on window when a link back into the app brought no session: a cancelled
 *  Google sign-in, or a reset link that expired or was used (limecore#147). */
export const LINK_FAILED_EVENT = 'limelog-link-failed';

// limelog#352: an expired or used emailed link can open the app from closed,
// before any screen listens, so it is kept until one takes it.
let expiredLink = false;

/** Whether an expired link is waiting to be told about; asking clears it. */
export function takeExpiredLink(): boolean {
  const waiting = expiredLink;
  expiredLink = false;
  return waiting;
}

export async function signInWithGoogle(): Promise<void> {
  const redirectTo = oauthRedirect();

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      skipBrowserRedirect: isNative(),
    },
  });

  if (error) throw error;

  if (isNative()) {
    if (!data?.url) throw new Error('No OAuth URL returned from Supabase');
    await Browser.open({ url: data.url, presentationStyle: 'popover' });
  }
  // Web path: Supabase JS performs the redirect itself, page navigates away.
}

let deepLinkInitialized = false;

export function initOAuthDeepLinkListener(): void {
  if (deepLinkInitialized) return;
  if (!isNative()) return;
  deepLinkInitialized = true;

  void App.addListener('appUrlOpen', async ({ url }) => {
    if (!url.startsWith(NATIVE_REDIRECT)) return;

    try {
      const parsed = new URL(url);
      const code = parsed.searchParams.get('code');
      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) throw error;
      } else {
        // A cancelled Google sign-in has no such code, and needs no words.
        if (/[?#&]error_code=otp_expired/.test(url)) expiredLink = true;
        window.dispatchEvent(new Event(LINK_FAILED_EVENT));
      }
      // No implicit-flow (URL-fragment token) fallback: the app is PKCE-only
      // (supabase.ts flowType: 'pkce'), and MainActivity is an exported,
      // BROWSABLE deep-link target — so trusting access_token/refresh_token
      // straight out of the hash would let any app or crafted link fixate a
      // session with attacker-controlled tokens. Only the verified ?code=
      // exchange (PKCE code_verifier bound) is accepted.
    } catch (err) {
       
      console.warn('[nexus] OAuth callback failed:', err);
      window.dispatchEvent(new Event(LINK_FAILED_EVENT));
    } finally {
      await Browser.close().catch(() => undefined);
    }
  });
}
