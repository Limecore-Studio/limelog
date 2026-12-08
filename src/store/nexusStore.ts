import { create } from 'zustand';
import { Capacitor } from '@capacitor/core';
import { supabase, isNexusConfigured, readStoredSession, clearStoredSession, storedRefreshToken } from '@/lib/supabase';
// v1.21 (LimeLog#116): only the email sign-in and sign-up use it.
const captcha = () => import('@/lib/captcha');
import { signInWithGoogle as oauthSignInWithGoogle, initOAuthDeepLinkListener } from '@/lib/oauth';
import { setGuestMode, isGuestMode } from '@/lib/guestMode';
// v1.21.1 (limecore#101): on demand. Startup only reaches it when there is no
// session to resume; the screens that offer it load on demand too.
const suiteSso = () => import('@/lib/suiteSso');
import type { InheritResult } from '@/lib/suiteSso';
import { scheduleOriginStamp } from '@/lib/originMarker';
// v1.2 — outbox replaces nexusSync's drainPendingQueue/getPendingCount as the
// persistence + retry layer. The actual push handler (pushWorkoutToNexus) is
// still in nexusSync.ts; the outbox dispatches to it via kind tables.
import {
  drain as outboxDrain,
  getStatus as outboxStatus,
  installDrainTriggers as outboxInstallTriggers,
  noteError as outboxNoteError,
  type OutboxStatus,
} from '@/lib/outbox';
// v1.21.1 (limecore#87): on demand; it records nothing without consent.
const appOpens = () => import('@/lib/appOpens');
import { useThemeStore } from '@/store/themeStore';
import { version as appVersion } from '../../package.json';
import i18n from '@/i18n';
// v1.18.1 (LimeLog#88) — the account-scoped local data is cleared in one
// place (accountWipe.ts), by sign-out and by a different account's session
// arriving (accountOwner.ts).
import { wipeAccountLocalData, wipeUnownedLocalData, restoreAccountData, heldGuestData } from '@/lib/accountWipe';
import {
  adoptLocalData,
  clearOwner,
  configureAccountOwner,
  loadOwnerRecord,
  ownerRecordKnown,
  ownerRecordPending,
  readOwner,
  readOwnerEmail,
  answerGuestData as answerGuestDataFor,
  type GuestHeld,
} from '@/lib/accountOwner';

import { readSyncEnabled, writeSyncEnabled } from '@/lib/syncSetting';

/** v1.18.1 (LimeLog#91) — what "Continue as guest" asks about: the local
 *  data of an account whose session ended without a sign-out. */
export interface HeldAccountData {
  /** The account's email, when it was recorded with the owner. */
  email: string | null;
  /** Changes in the outbox not yet sent. */
  unsynced: number;
}

interface NexusStore {
  configured: boolean;
  syncEnabled: boolean;
  userEmail: string | null;
  /** Display name from the identity provider, when it gives one. Needed so the
   *  avatar can show the same initials as NCC and StudyDesk, which both derive
   *  from the name and fall back to the address. Tracking only the email meant
   *  LimeLog could never agree with them. */
  userName: string | null;
  /** v1.18.1 (LimeLog#85) — the signed-in account's id, set with `userEmail`.
   *  The recovery pull is keyed by it (lib/recoveryGate.ts): the email can
   *  change under the same account, and a token refresh or a resume reports
   *  the same id again, which must not count as a new sign-in. */
  userId: string | null;
  /** A session exists in storage but this launch could not confirm it — the
   *  refresh needed the network and the network was not there.
   *
   *  It is deliberately NOT the same as being signed out, and the auth gate
   *  treats it differently. Signing someone out because a request failed is
   *  the bug this flag exists to close: the credentials were fine, the radio
   *  was not, and the app threw the session away on their behalf. Set only
   *  when storage HAD something (a fresh install errors with no session and
   *  no error, so it never lands here). */
  sessionUnverified: boolean;
  /** v1.18.1 (LimeLog#66): a sign-out that could not reach the server is
   *  still settling. Signing in waits until it has (NexusSyncCard). */
  signOutPending: boolean;
  /** v1.18.1 (LimeLog#85) — `signOut()` is running, from before it wipes the
   *  local logs until it returns. The recovery pull does not start meanwhile,
   *  and a pull already running is not let write its results. */
  signingOut: boolean;
  loading: boolean;
  lastError: string | null;
  pendingCount: number;
  lastPushAt: string | null;
  /** v1.2 — full outbox snapshot for the Settings status panel. Includes
   *  oldestEnqueuedAt, stuck count, lastError, lastSuccessAt — surfaced in
   *  the NexusSyncCard for diagnostic visibility. */
  outboxStatus: OutboxStatus;
  /** v1.22 (limecore#95) — an account signed in over data logged as a guest,
   *  and the person has not said yet whether it keeps it. Nothing is sent or
   *  pulled for the account meanwhile. GuestDataPrompt asks. */
  guestDataAsk: { userId: string; email: string | null; held: GuestHeld } | null;
  /** Keep (true) adds the guest data to the account; false deletes it from
   *  the device. Returns false when the delete did not fully happen. */
  answerGuestData: (keep: boolean) => boolean;

  init: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  /** Resolves with whether the account still needs email confirmation — see
   *  the implementation note. Callers that don't care may ignore it. */
  signUp: (email: string, password: string) => Promise<{ needsConfirmation: boolean }>;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  /** v1.18.1 (LimeLog#91) — enter guest mode. When the local data still
   *  belongs to an account (its session ended without a sign-out), `ask` is
   *  shown first; on yes the data is cleared as a sign-out clears it, on no
   *  nothing changes. Resolves with whether guest mode was entered; rejects,
   *  with a message to show, when the clear failed (LimeLog#94). */
  continueAsGuest: (ask: (held: HeldAccountData) => Promise<boolean>) => Promise<boolean>;
  /** v1.21.1 (LimeLog#138) — "Continue with Nexus". When the local data
   *  belongs to an account (its session ended without a sign-out) and NCC is
   *  signed in to a different one, `ask` is shown first, with NCC's address:
   *  taking that account up clears this one's data as a sign-out does. On no
   *  nothing changes and it resolves `{ ok: false, reason: 'cancelled' }`. */
  continueWithNexus: (
    ask: (held: HeldAccountData & { nexusEmail: string | null }) => Promise<boolean>,
  ) => Promise<InheritResult>;
  setSyncEnabled: (v: boolean) => void;
  retryPending: () => Promise<{ sent: number; remaining: number }>;
  refreshPendingCount: () => void;
  setLastPushAt: (iso: string) => void;
}

/** The provider's display name, or null. Supabase puts Google's on
 *  user_metadata.full_name; some providers use `name`. */
function displayNameOf(user: { user_metadata?: Record<string, unknown> } | null | undefined): string | null {
  const meta = user?.user_metadata ?? {};
  const n = String(meta.full_name || meta.name || '').trim();
  return n || null;
}

// v1.18.1 (LimeLog#66): a sign-out that could not reach the server removes
// the stored session itself. Its signOut() call is still queued behind any
// token refresh in flight, and that refresh can save the session again and
// report it; until the call settles, a session reported is not taken up.
let signOutHold = false;
/** How long sign-out waits for the server before removing the session here. */
const SIGN_OUT_WAIT_MS = 5000;

export const useNexusStore = create<NexusStore>((set, get) => ({
  configured: isNexusConfigured,
  syncEnabled: readSyncEnabled(),
  userEmail: null,
  userName: null,
  userId: null,
  sessionUnverified: false,
  signOutPending: false,
  signingOut: false,
  loading: false,
  lastError: null,
  pendingCount: outboxStatus().pending,
  outboxStatus: outboxStatus(),
  lastPushAt: null,
  guestDataAsk: null,

  answerGuestData: (keep) => {
    const ask = get().guestDataAsk;
    if (!ask) return true;
    if (!answerGuestDataFor(ask.userId, keep)) return false;
    set({ guestDataAsk: null });
    const s = get();
    if (s.userId === ask.userId && takeUp(s.userId, s.userEmail) && s.syncEnabled) {
      void outboxDrain().then((result) => {
        useNexusStore.setState({ pendingCount: result.remaining, outboxStatus: outboxStatus() });
      });
    }
    return true;
  },

  init: async () => {
    if (!isNexusConfigured) return;
    initOAuthDeepLinkListener();
    // v1.18.1 (LimeLog#92) — the owner record mirrored in Preferences, read
    // before anything below takes the local data up (the stored session just
    // after, the auth listener, the drain the triggers start).
    await loadOwnerRecord();
    // v1.2 — install global drain triggers (window.online + visibilitychange).
    // Idempotent — safe to call multiple times. Returns a teardown helper that
    // we intentionally don't use; the listeners live for the app's lifetime.
    outboxInstallTriggers();
    set({ loading: true });
    try {
      // v1.19 — LL#64: render from the stored session first.
      //
      // The v1.13 race below bounded the wait for `getSession()` at six
      // seconds, but it was still a wait, and every offline launch more than
      // about an hour after the last refresh paid all of it: an expired
      // access token sends `getSession()` into auth-js's refresh retry chain
      // (~25 s offline, up to ~51 s), so the race always lost to its timer.
      //
      // A session in storage is enough to know who to render for. Read it
      // with no network, open the app on it, and resolve init now; the
      // `getSession()` that used to gate the launch carries on in `settle()`
      // and the auth listener below reports what it finds. Flagged
      // unverified on every launch, not only when the token is past expiry:
      // it means "shown from storage, auth-js has not answered yet", which
      // for a fresh token lasts milliseconds, and it closes the window where
      // a token that read as fresh here crosses auth-js's 90 s expiry margin
      // before its answer arrives. Only the auth gate and the recovery pull
      // read the flag, and with an email set the gate is satisfied anyway.
      const stored = await readStoredSession();
      if (stored) {
        if (stored.expired) console.warn('[nexus] access token expired; opening on the stored session while it refreshes');
        // v1.18.1 (LimeLog#88) — before the account is shown or anything is
        // pulled or sent. Offline and unverified, the stored session of the
        // owner changes nothing here; another account's (an app closed
        // between its sign-in and the listener below) clears the previous
        // account's data first.
        takeUp(stored.user.id, stored.user.email);
        set({
          userEmail: stored.user.email ?? null,
          userName: displayNameOf(stored.user),
          userId: stored.user.id ?? null,
          sessionUnverified: true,
          loading: false,
        });
      }

      // v1.19 — LL#65: the listener goes up BEFORE anything asks for the
      // session, so it hears every answer that request produces. It used to
      // be registered after the race, so the refresh that eventually failed
      // offline surfaced as an `INITIAL_SESSION` with a null session while
      // the stored session was still there — and the handler took that as a
      // sign-out, about 76 s into an offline launch.
      //
      // `answers` counts the events that settle the session (everything but
      // INITIAL_SESSION, which is the same answer `getSession()` gives).
      // `settle()` checks it before writing, so its older answer never
      // overwrites one that landed while it was still waiting.
      let answers = 0;
      supabase.auth.onAuthStateChange((event, session) => {
        if (signOutHold && session) return;
        // INITIAL_SESSION with no session is auth-js reporting that it could
        // not load one — offline, that means the refresh failed, not that
        // the account is gone. A real sign-out arrives as SIGNED_OUT (a
        // refresh token the server rejects removes the session and emits it),
        // so while the stored session is unconfirmed this is not an answer.
        if (event === 'INITIAL_SESSION' && !session && get().sessionUnverified) return;
        if (event !== 'INITIAL_SESSION') answers++;
        const wasSignedIn = Boolean(get().userEmail);
        const wasUnverified = get().sessionUnverified;
        const nowSignedIn = Boolean(session?.user);
        // v1.18.1 (LimeLog#88) — the session's account takes up the local
        // data, BEFORE the set below: that set starts the recovery pull (the
        // gate in App.tsx subscribes to it) and the drain further down. The
        // same account keeps its data and unsent changes; another account's
        // session clears the previous account's first. A SIGNED_OUT (no
        // session) changes nothing: the next account to sign in decides, so
        // signing back in as the same account keeps the work done meanwhile.
        if (session?.user?.id) takeUp(session.user.id, session.user.email);
        // Anything that gets here is an ANSWER about the session — a refresh
        // that landed, a session auth-js loaded, or a sign-out the server
        // actually asserted. Either way the "could not reach the server to
        // ask" state is over, so the flag clears; leaving it set would hold
        // the auth gate open after a real sign-out.
        set({
          userEmail: session?.user?.email ?? null,
          userName: displayNameOf(session?.user),
          userId: session?.user?.id ?? null,
          sessionUnverified: false,
        });
        scheduleOriginStamp(session?.user ?? null);
        // v1.1 — clear guestMode on any successful sign-in. Without this,
        // a user who signed out (which sets guestMode=true) and later signs
        // in via NexusSyncCard's form would keep guestMode=true while
        // having a real session. The gate would still work (userEmail
        // wins), but if their session ever expired, the next cold start
        // would silently land them in guest mode instead of attempting
        // auto-inherit. Centralizing the clear here means every sign-in
        // path (email, Google, Nexus inherit, restored session) converges
        // to the same state.
        if (event === 'SIGNED_IN') {
          void setGuestMode(false);
          window.dispatchEvent(new CustomEvent('limelog:guest-mode-changed'));
          // v1.12 Item 5 — a supporter who signs in mid-session should see the
          // perk without restarting. `force` skips the six-hour cache, which
          // would otherwise serve the "not entitled" answer cached moments ago
          // while signed out.
          if (session?.user?.id) void useThemeStore.getState().syncEntitlement(session.user.id, { force: true });
          // v1.18.1 (LimeLog#82) — record the new account's open now. Opens
          // are recorded at launch and on resume; someone who signs in
          // mid-launch (the next person on a shared device, after sign-out
          // cleared the day guard) otherwise waited for the next resume.
          // Deferred: recordAppOpen asks auth-js for the session, and auth-js
          // holds its lock while this listener runs (see referralSource.ts).
          // A repeat is a no-op: the day guard stops it.
          setTimeout(() => void appOpens().then((m) => m.recordAppOpen(appVersion)), 0);
        }
        // Signing out ends the entitlement with it. `syncEntitlement(null)`
        // clears the cache and hands the store `false`, which drops a paid
        // theme back to lime — otherwise signing out of a supporter account
        // leaves the perk running on a device with no account behind it.
        if (event === 'SIGNED_OUT') {
          void useThemeStore.getState().syncEntitlement(null);
        }
        // v1.19 — `wasUnverified`: an unconfirmed session now carries its
        // email from storage, so "was signed out" alone no longer catches the
        // moment it is confirmed — the moment queued work can finally go.
        if ((!wasSignedIn || wasUnverified) && nowSignedIn && get().syncEnabled) {
          void outboxDrain().then((result) => {
            const status = outboxStatus();
            set({ pendingCount: result.remaining, outboxStatus: status });
          });
        }
      });

      const settle = async () => {
        try {
          // v1.13 — getSession(), not getUser().
          //
          // `getUser()` is a REQUEST to /auth/v1/user on every single cold start,
          // and the old code read `.data.user` while discarding the error. So a
          // launch with no signal — a tunnel, a dead zone, wifi that associates
          // before it routes, a phone whose radio is not up yet — produced
          // `user = null`, indistinguishable from being signed out. The inherit
          // below then needed the network too, failed the same way, and the app
          // rendered FirstLaunchAuth over a session that was sitting in storage,
          // valid, the whole time.
          //
          // That is the "I keep getting logged out" report with nothing on the
          // server to corroborate it: 66 token refreshes in the sample window,
          // all 200, no revoked families, no time-boxed sessions. Nothing
          // happened server-side because nothing was ever asked of it.
          //
          // `getSession()` reads local storage and only touches the network when
          // the access token has actually expired. StudyDesk and NCC have both
          // resolved their session this way all along; this app was the outlier.
          // Bounded, for the reason StudyDesk's suiteSso.js records as item G: an
          // unbounded await in a session-init path does not fail, it HANGS, and
          // the app sits on its loading label until the OS-level TCP timeout —
          // minutes, not seconds. `getSession()` refreshes an expired token, and
          // supabase-js retries that refresh with backoff, so a dead network here
          // is measured in retries rather than one failure. Reproduced: an
          // offline cold start with an expired token left the app on "LOADING…"
          // past nine seconds with six refresh attempts made.
          //
          // Six seconds is longer than any plausible refresh on a slow mobile
          // connection and far shorter than a TCP timeout. Expiring early costs a
          // launch that starts in the unverified state and resolves itself the
          // moment the refresh lands; not expiring at all costs an app that never
          // opens.
          //
          // v1.19 — LL#64: with a stored session this no longer gates the
          // launch (see above); the bound now only decides when the follow-up
          // work at the end of this function runs.
          const resolved = await Promise.race([
            supabase.auth.getSession().then(
              (r) => ({ data: r.data, error: r.error }),
              (error: unknown) => ({ data: { session: null }, error: error as { message?: string } }),
            ),
            new Promise<{ data: { session: null }; error: { message: string } }>((res) =>
              setTimeout(() => res({ data: { session: null }, error: { message: 'timed out resolving the session' } }), 6000),
            ),
          ]);
          const { data: sessionData, error: sessionError } = resolved;
          let user = sessionData.session?.user ?? null;
          // An empty store returns {session: null, error: null}. An error with no
          // session therefore means there WAS one and it could not be refreshed —
          // keep that apart from being signed out. See `sessionUnverified`.
          const unverified = !user && !!sessionError;
          if (unverified) {
            console.warn('[nexus] session present but unverifiable this launch:', sessionError?.message);
          }

          // v1.1 — auto-inherit from NCC on cold start when no local session.
          //
          // Why: Supabase rotates refresh_tokens on every refresh (default
          // behavior). NCC + LimeLog + StudyDesk all share ONE logical session
          // via the SSO bundle, but each app's supabase client persists its own
          // copy. Whichever side refreshes second gets a stale refresh_token,
          // its auto-refresh fails, and onAuthStateChange fires SIGNED_OUT.
          // Symptom: every cold start of LimeLog (after NCC has rotated in the
          // background) lands the user on the auth screen needing to tap
          // "Continue with Nexus" again. Reported 2026-05-28.
          //
          // Fix: when getUser() returns no user, probe NCC's ContentProvider
          // and silently inherit. As long as NCC is signed in, this re-syncs
          // LimeLog to the latest published bundle. The user never sees the
          // auth screen unless NCC itself has signed out. Guest mode and the
          // web platform short-circuit this path — guests opted out of auth
          // explicitly; web has no native plugin to call.
          //
          // `!unverified` is new: inheriting is for an app that has no session,
          // not for one whose session merely could not be reached. Probing NCC
          // over the same dead network would only spend the SSO timeout before
          // failing the same way.
          if (!user && !unverified && Capacitor.isNativePlatform() && !isGuestMode()) {
            try {
              // v1.19 — LL#64: bounded. The inherit is two network calls (the
              // suite-session function, then redeeming its credential), and
              // with no stored session the launch is waiting on it. Past three
              // seconds the app opens on the sign-in screen and the inherit
              // carries on; if it lands, its SIGNED_IN reaches the listener
              // above and flips the gate.
              //
              // v1.21.1 (limecore#111) — only this device's own account. A
              // different account signed in to NCC would be taken up by the
              // account-switch wipe, deleting the previous account's unsynced
              // workouts and local-only photos without a word. The sign-in
              // screen still offers it, as the user's choice. A stale NCC
              // session ('nexus-stale') ends here too, on the sign-in screen.
              const result = await Promise.race([
                suiteSso().then((m) => m.inheritFromNexus({ onlyUserId: readOwner() })),
                new Promise<null>((res) => setTimeout(() => res(null), 3000)),
              ]);
              if (!result) console.warn('[nexus] auto-inherit still running after 3 s; not holding the launch for it');
              if (result?.ok) {
                user = (await supabase.auth.getSession()).data.session?.user ?? null;
              }
            } catch (e) {
              // Silent — fall through to no-user state, FirstLaunchAuth will
              // render with the manual Continue-with-Nexus affordance as the
              // user-visible fallback.
              console.warn('[nexus] auto-inherit on init failed:', e);
            }
          }

          // v1.19 — two cases where this answer is not the one to write:
          //   - an auth event landed while it was being fetched (`answers`),
          //     which is newer than anything computed here;
          //   - the session came from storage and could not be checked. The
          //     app is already showing it; writing `user` (null) would sign
          //     the user out of the screen for want of a network. Leave it
          //     unverified and let the refresh, when it lands, answer.
          // ...and not while a sign-out is settling: the session this read
          // found is the one being signed out (v1.18.1, LimeLog#66).
          if (!answers && !(stored && unverified) && !signOutHold) {
            // v1.18.1 (LimeLog#88) — only here, with the set: an answer that
            // an auth event overtook may name an account that is no longer
            // the session's, and must not clear the current one's data.
            if (user?.id) takeUp(user.id, user.email);
            set({
              userEmail: user?.email ?? null,
              userName: displayNameOf(user),
              userId: user?.id ?? null,
              sessionUnverified: unverified,
            });
          }
          set({ loading: false });

          // ACT-5 — cover the restored-session path too, not just fresh sign-ins.
          // Every account that predates this instrumentation only ever appears here.
          scheduleOriginStamp(user ?? null);

          // v1.12 Item 0 — retention. Placed after the SSO inherit above rather
          // than at component mount: on a cold start LimeLog usually has no
          // session until that call resolves, and an open recorded before it would
          // find no user and be skipped. The visibilitychange listener installed
          // here covers the commoner case — the app resumed from the background
          // days later without the process having died.
          void appOpens().then((m) => m.watchAppOpens(appVersion));

          // v1.12 Item 5 — supporter entitlement, sited here for the same reason
          // as the line above: on a cold start there is usually no session until
          // the SSO inherit resolves, and asking earlier would cache a "not
          // entitled" answer for six hours.
          // Routed through the theme store rather than calling
          // `refreshEntitlement` directly. The raw call updates the cache and
          // nothing else — the store's `setEntitled` is what demotes a paid theme
          // when an entitlement has lapsed, and without it a lapsed supporter
          // keeps Cast Iron until they happen to restart the app.
          if (user?.id) void useThemeStore.getState().syncEntitlement(user.id);

          if (user && get().syncEnabled) {
            const result = await outboxDrain();
            set({ pendingCount: result.remaining, outboxStatus: outboxStatus() });
          }
        } catch (err) {
          set({ loading: false, lastError: err instanceof Error ? err.message : String(err) });
        }
      };
      // With a stored session the app is already open on it; nothing here
      // may hold the launch. Without one the gate needs this answer first —
      // bounded by the six-second race and the three-second inherit above.
      if (stored) void settle();
      else await settle();
    } catch (err) {
      set({ loading: false, lastError: err instanceof Error ? err.message : String(err) });
    }
  },

  signIn: async (email, password) => {
    set({ loading: true, lastError: null });
    // withCaptcha only involves hCaptcha if the server asks for it — see
    // lib/captcha.ts for why this is not a widget on the screen.
    const { withCaptcha } = await captcha();
    const { data, error } = await withCaptcha((captchaToken) =>
      supabase.auth.signInWithPassword({ email, password, options: { captchaToken } }));
    if (error) {
      set({ loading: false, lastError: error.message });
      throw error;
    }
    // v1.18.1 (LimeLog#88) — the listener has normally done this already
    // (auth-js reports SIGNED_IN before the call returns); a no-op then.
    takeUp(data.user?.id, data.user?.email);
    set({ userEmail: data.user?.email ?? null, userName: displayNameOf(data.user), userId: data.user?.id ?? null, loading: false });

    if (get().syncEnabled) {
      const result = await outboxDrain();
      set({ pendingCount: result.remaining, outboxStatus: outboxStatus() });
    }
  },

  signUp: async (email, password) => {
    set({ loading: true, lastError: null });
    const { withCaptcha } = await captcha();
    const { data, error } = await withCaptcha((captchaToken) =>
      supabase.auth.signUp({ email, password, options: { captchaToken } }));
    if (error) {
      set({ loading: false, lastError: error.message });
      throw error;
    }
    // v1.18.1 (LimeLog#85) — the id only with a session: an account still
    // awaiting confirmation cannot be pulled for yet, and its SIGNED_IN, when
    // confirmed, sets the id and starts the recovery pull then.
    // v1.18.1 (LimeLog#88) — and takes up the local data then, likewise.
    if (data.session) takeUp(data.user?.id, data.user?.email);
    set({
      userEmail: data.user?.email ?? null,
      userName: displayNameOf(data.user),
      userId: data.session ? data.user?.id ?? null : null,
      loading: false,
    });
    // AUTH-2 — Supabase returns a session only when the project auto-confirms.
    // With confirmation required, `session` is null and the caller has to show
    // the code step rather than waiting on an auth-state change that never
    // comes. Reported rather than inferred: previously a successful signup
    // awaiting confirmation looked identical to a stall.
    return { needsConfirmation: !data.session };
  },

  signInWithGoogle: async () => {
    set({ loading: true, lastError: null });
    try {
      await oauthSignInWithGoogle();
      // Web flow redirects away; native flow returns here and the auth-state listener picks up the session.
      set({ loading: false });
    } catch (err) {
      set({ loading: false, lastError: err instanceof Error ? err.message : String(err) });
      throw err;
    }
  },

  signOut: async () => {
    // v1.18.1 (LimeLog#85) — first, before the wipe below: a recovery pull
    // still running must not write the signed-out account's workouts back
    // into the emptied store, and none may start until this returns.
    // `finally`, so a sign-out that throws part-way cannot block the pull for
    // the rest of the launch.
    // v1.22 (limecore#95) — a guest question still open is moot: the data
    // goes with the sign-out, and none of it is set aside for the account.
    const guestPending = get().guestDataAsk !== null;
    set({ signingOut: true, guestDataAsk: null });
    try {
      set({ loading: true, lastError: null });
      // The account's local data, outbox first, BEFORE the auth round-trip
      // (accountWipe.ts has the list and the reasons; v1.2, v1.2.1, v1.12,
      // LimeLog#82). Programs, exercises and device settings stay. guestMode
      // is set below, not cleared — see there.
      // v1.18.1 (LimeLog#90) — the personal records and the profile are set
      // aside for the account they belong to: the recorded owner, or the
      // session's account when none was recorded.
      // v1.18.1 (LimeLog#94) — while the owner record is still being read
      // (the holding screen's sign-out after a read that does not answer)
      // the owner is not known: nothing is set aside for anyone, and the
      // records and profile go with the rest (wipeUnownedLocalData).
      const wiped = ownerRecordPending() || guestPending
        ? wipeUnownedLocalData()
        : wipeAccountLocalData(readOwner() ?? get().userId);
      // v1.18.1 (LimeLog#88) — the data has no owner now. A guest carrying on
      // adds data the next account to sign in takes up, as before.
      // v1.18.1 (LimeLog#94) — only when the clear fully happened. What a
      // failed one left stays its owner's, so the next account to sign in
      // clears it first and nothing of it is sent meanwhile, and a guest is
      // asked about it first (dataReady 'held' → the "Continue as guest"
      // question, LimeLog#91). The session ends either way.
      if (wiped) clearOwner();
      // v1.18.1 (LimeLog#66): the data above is already gone, so the session
      // has to go too, server or not. Offline, auth-js first resolves the
      // session (an expired token means its refresh retry chain, up to ~51 s)
      // and then returns a network error WITHOUT removing it: the user stayed
      // signed in with an empty app. Give the server a few seconds; past that,
      // or on any error, remove the stored session here. auth-js then emits no
      // SIGNED_OUT, so the entitlement is dropped here as that event would.
      signOutHold = true;
      // The session being signed out, so the clean-up below can tell it from a
      // sign-in that lands meanwhile.
      const signedOutToken = await storedRefreshToken();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const call = supabase.auth
        .signOut({ scope: 'local' })
        .then(({ error }) => error ?? null, (e: unknown) => (e instanceof Error ? e : new Error(String(e))));
      const outcome = await Promise.race([
        call,
        new Promise<'timeout'>((res) => {
          timer = setTimeout(() => res('timeout'), SIGN_OUT_WAIT_MS);
        }),
      ]);
      clearTimeout(timer);
      if (outcome) {
        console.warn('[nexus] sign-out did not reach the server; removing the local session:', outcome === 'timeout' ? 'timed out' : outcome.message);
        await clearStoredSession();
        void useThemeStore.getState().syncEntitlement(null);
        // A refresh ahead of the call may save the session again before the
        // call runs; when it settles, remove it once more if it failed, but
        // only if it is still the signed-out one. Signing in is disabled until
        // then (signOutPending), so nothing newer should be there; this makes
        // sure of it.
        set({ signOutPending: true });
        void call.then(async (late) => {
          if (late && signedOutToken !== undefined) await clearStoredSession(signedOutToken);
          signOutHold = false;
          set({ signOutPending: false });
        });
      } else {
        signOutHold = false;
      }
      // v1.1 — set guestMode TRUE on sign-out (was previously cleared to false).
      //
      // Why: nexusStore.init silently re-inherits from NCC on cold start if
      // the local session is missing AND guestMode is false (see the
      // refresh-token-rotation fix earlier in this file). Setting guestMode
      // to false here would mean the user's next app launch silently undoes
      // their sign-out by inheriting NCC's still-active session — bug report
      // 2026-05-28 "sign out buttons don't seem to do anything."
      //
      // Setting it to TRUE achieves two goals:
      //   1. The user lands in guest mode immediately. The app stays usable
      //      (no FirstLaunchAuth bounce); NexusSyncCard flips from the
      //      signed-in view to the sign-in form, which is the clear visible
      //      confirmation that sign-out completed.
      //   2. The next cold start respects guestMode and skips auto-inherit.
      //      The sign-out actually sticks.
      //
      // To re-sign-in later, the user opens Profile → Settings → Nexus sync
      // and uses Continue with Nexus / Google / email. Those paths each
      // clear guestMode via their own success handlers.
      // v1.18.1 (LimeLog#85): the account is cleared before the guest-mode
      // write, so a failure there cannot leave the old user on screen (and
      // the recovery gate re-pulling for them when `signingOut` drops).
      set({
        userEmail: null,
        userName: null,
        userId: null,
        // A fallback sign-out emits no SIGNED_OUT to clear this (v1.18.1).
        sessionUnverified: false,
      });
      // v1.18.1 (LimeLog#88) — once more, now the session is gone: nothing
      // takes the data up while a sign-out runs (see the hooks below), but a
      // record written before `signingOut` was set must not outlive it.
      if (wiped) clearOwner();
      await setGuestMode(true);
      window.dispatchEvent(new CustomEvent('limelog:guest-mode-changed'));
      set({
        loading: false,
        pendingCount: 0,
        outboxStatus: outboxStatus(),
      });
    } finally {
      set({ signingOut: false });
    }
  },

  continueAsGuest: async (ask) => {
    // v1.18.1 (LimeLog#91) — after a session that ended without a sign-out,
    // the local data is still the account's (LimeLog#88), so a guest carrying
    // on would see it and add to it. Ask first; yes clears it as a sign-out
    // does (records and profile set aside for the account) and leaves no
    // owner, so the guest starts empty.
    // v1.18.1 (LimeLog#92) — a mirrored record still being read may name
    // the account whose data this is.
    await ownerRecordKnown();
    const owner = readOwner();
    if (owner !== null && !get().userId) {
      const go = await ask({ email: readOwnerEmail(), unsynced: outboxStatus().pending });
      if (!go) return false;
      // v1.18.1 (LimeLog#94) — a clear that failed keeps the record (see
      // signOut), so the question comes again rather than a guest carrying
      // on with what was left.
      if (!wipeAccountLocalData(owner)) {
        const left = outboxStatus();
        set({ pendingCount: left.pending, outboxStatus: left });
        // Said on the sign-in screen (FirstLaunchAuth), not just logged.
        throw new Error(i18n.t('auth.guestClearFailed'));
      }
      clearOwner();
      const status = outboxStatus();
      set({ pendingCount: status.pending, outboxStatus: status });
    }
    await setGuestMode(true);
    return true;
  },

  continueWithNexus: async (ask) => {
    // v1.21.1 (LimeLog#138) — the button used to take up whatever account
    // NCC had. For a different one, that clears this account's local data
    // (unsent workouts, local-only photos) through takeUp; the startup path
    // already refuses it (limecore#111), so this is the one place left where
    // it can happen, and it now asks first, as continueAsGuest does.
    const { inheritFromNexus } = await suiteSso();
    await ownerRecordKnown();
    const owner = get().userId ? null : readOwner();
    const first = await inheritFromNexus({ onlyUserId: owner });
    if (first.reason !== 'other-account') return first;
    const go = await ask({
      email: readOwnerEmail(),
      unsynced: outboxStatus().pending,
      nexusEmail: first.email ?? null,
    });
    if (!go) return { ok: false, reason: 'cancelled' };
    return inheritFromNexus();
  },

  setSyncEnabled: (v) => {
    writeSyncEnabled(v);
    set({ syncEnabled: v });
  },

  retryPending: async () => {
    // v1.18.1 (LimeLog#88) — Retry now and coming back online also retry
    // taking the data up, for a clear of the previous account's data that
    // failed (the drain itself only checks). The id is the store's, which
    // only the auth paths set.
    const uid = get().userId;
    if (uid) takeUp(uid, get().userEmail);
    const result = await outboxDrain();
    set({ pendingCount: result.remaining, outboxStatus: outboxStatus() });
    return result;
  },

  refreshPendingCount: () => {
    const status = outboxStatus();
    set({ pendingCount: status.pending, outboxStatus: status });
  },

  setLastPushAt: (iso) => {
    set({ lastPushAt: iso });
  },
}));

// v1.18.1 (LimeLog#88) — the auth paths above take the local data up for
// the session's account before they set it; a different account's session
// clears the previous account's data with the sign-out clear. The outbox only
// checks the owner. After it, the store is told, so the queue count updates
// and the recovery gate (App.tsx), which waits for the data to be the
// account's, looks again.
function takeUp(userId: string | null | undefined, email?: string | null): boolean {
  const ok = adoptLocalData(userId, email);
  const status = outboxStatus();
  useNexusStore.setState({ pendingCount: status.pending, outboxStatus: status });
  return ok;
}

// Nothing takes the data up while a sign-out runs: it has just been cleared,
// and the session reported meanwhile is the one being signed out.
configureAccountOwner({
  wipe: (previousOwner) => {
    console.warn('[nexus] local data belonged to another account; clearing it before this account syncs');
    const ok = wipeAccountLocalData(previousOwner);
    // A clear that failed leaves sync waiting; say so where sync errors show.
    if (!ok) outboxNoteError(i18n.t('sync.waitingForClear'));
    return ok;
  },
  paused: () => {
    const s = useNexusStore.getState();
    return signOutHold || s.signingOut || s.signOutPending;
  },
  // v1.18.1 (LimeLog#90) — the account taking the device up gets back the
  // records and profile set aside for it when it last left.
  restore: (userId) => restoreAccountData(userId),
  // v1.22 (limecore#95) — the guest question.
  guestData: () => heldGuestData(outboxStatus().pending),
  askGuest: (userId, email, held) => {
    if (useNexusStore.getState().guestDataAsk?.userId === userId) return;
    useNexusStore.setState({ guestDataAsk: { userId, email, held } });
  },
  discardGuest: () => {
    const ok = wipeUnownedLocalData();
    const status = outboxStatus();
    useNexusStore.setState({ pendingCount: status.pending, outboxStatus: status });
    return ok;
  },
  // v1.18.1 (LimeLog#92) — the mirrored record answered after the launch
  // stopped waiting for it; the take-ups refused meanwhile (stored session,
  // auth listener) happen now, then the queue that waited for them.
  recordSettled: () => {
    const s = useNexusStore.getState();
    // v1.18.1 (LimeLog#94) — with no account signed in the store is still
    // told: the screens wait for the record too (dataReady.ts).
    if (!s.userId) {
      useNexusStore.setState({ outboxStatus: outboxStatus() });
      return;
    }
    if (!takeUp(s.userId, s.userEmail) || !s.syncEnabled) return;
    void outboxDrain().then((result) => {
      useNexusStore.setState({ pendingCount: result.remaining, outboxStatus: outboxStatus() });
    });
  },
});
