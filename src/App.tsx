import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { BrowserRouter, Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore — installed separately; see notifications.ts setup comment
import { LocalNotifications } from '@capacitor/local-notifications';
import { Layout } from '@/components/Layout';
import { TodayPage } from '@/pages/TodayPage';
import { useProgramStore } from '@/store/programStore';
import { useNexusStore } from '@/store/nexusStore';
import { useLogStore } from '@/store/logStore';
import { useBodyMetricsStore } from '@/store/bodyMetricsStore';
import type { BodyMetric } from '@/types/bodyMetrics';
import { isGuestMode } from '@/lib/guestMode';
import { isOnboarded, setOnboarded, hydrateOnboardedFromCloud, markOnboardedCloud, canAnswerLocallyNow } from '@/lib/onboarding';
import { phaseSessions, resolvePhase } from '@/lib/todaySessions';
import { createRecoveryGate } from '@/lib/recoveryGate';
import { markPulled } from '@/lib/pullStamp';
import { createLiveSync } from '@/lib/liveSync';
import { isRecoveryPending, subscribeRecovery } from '@/lib/passwordRecovery';
import { onPushed } from '@/lib/outbox';
import { readOwner } from '@/lib/accountOwner';
import { WORKOUT_ACTION_START } from '@/utils/notificationActions';
import { formatDayKey } from '@/utils/helpers';
// v1.21 (LimeLog#116): channel setup, labels and reminder scheduling all run
// from effects after the first frame, so the module loads on first use.
const notifications = () => import('@/utils/notifications');
import { OptionalChunk } from '@/components/OptionalChunk';
import { useDataReady, showsSignIn } from '@/lib/dataReady';
import { DataHold } from '@/components/DataHold';
import { useConfirm } from '@/components/confirmContext';
import { onStorageFull } from '@/utils/storage';
import { initDeepLinks, onDeepLink } from '@/lib/deepLinks';

// v1.17 (limecore#13): every page a launch does not open on is its own chunk,
// loaded the first time it is visited. Today (the index route) and the
// first-launch auth screen stay in the entry chunk.
const ProgramPage = lazy(() => import('@/pages/ProgramPage').then((m) => ({ default: m.ProgramPage })));
const ProgressPage = lazy(() => import('@/pages/ProgressPage').then((m) => ({ default: m.ProgressPage })));
const BodyMetricsPage = lazy(() => import('@/pages/BodyMetricsPage').then((m) => ({ default: m.BodyMetricsPage })));
const ProfilePage = lazy(() => import('@/pages/ProfilePage').then((m) => ({ default: m.ProfilePage })));
const LibraryPage = lazy(() => import('@/pages/LibraryPage').then((m) => ({ default: m.LibraryPage })));
const WorkoutPage = lazy(() => import('@/pages/WorkoutPage').then((m) => ({ default: m.WorkoutPage })));
// limecore#73 — on demand, like StudyDesk's AuthGate (StudyDesk#156): most
// launches are signed in and never show it, and the startup budget had 0.1 KiB
// left for the password rule it now carries.
const FirstLaunchAuth = lazy(() => import('@/components/FirstLaunchAuth').then((m) => ({ default: m.FirstLaunchAuth })));
const SignInRoute = lazy(() => import('@/components/SignInRoute').then((m) => ({ default: m.SignInRoute })));
const SetPasswordScreen = lazy(() => import('@/components/SetPasswordScreen').then((m) => ({ default: m.SetPasswordScreen })));
const OnboardingFlow = lazy(() => import('@/components/OnboardingFlow').then((m) => ({ default: m.OnboardingFlow })));
// v1.18.1 (LimeLog#70) — the two root overlays render nothing at launch (the
// PR card waits for a finished workout, the referral card for a 1.2 s beat
// and a new account), so they load after first paint. Still mounted from the
// start, each in its own Suspense, so neither waits on its chunk at the
// moment it has to appear.
const PRCelebrationModal = lazy(() => import('@/components/PRCelebrationModal').then((m) => ({ default: m.PRCelebrationModal })));
const ReferralPrompt = lazy(() => import('@/components/ReferralPrompt').then((m) => ({ default: m.ReferralPrompt })));
// v1.21.1 (limecore#87): the opt-in question for the app-open record and the update check.
const HealthConsentPrompt = lazy(() => import('@/components/HealthConsentPrompt').then((m) => ({ default: m.HealthConsentPrompt })));
const ConsentPrompt = lazy(() => import('@/components/ConsentPrompt').then((m) => ({ default: m.ConsentPrompt })));
// v1.22 (limecore#95): the guest-data question, loaded only when it is asked.
const GuestDataPrompt = lazy(() => import('@/components/GuestDataPrompt').then((m) => ({ default: m.GuestDataPrompt })));
// v1.23 (limecore#136): the Cancel banner for an account deletion that is
// waiting out its 7 days. Renders nothing unless one is pending.
const PendingDeletionBanner = lazy(() => import('@/components/PendingDeletionBanner').then((m) => ({ default: m.PendingDeletionBanner })));

// v1.20 — the workout pull loads on demand: it runs after sign-in, never on the
// way to the first screen, and the startup bundle needed the room (LimeLog#110).
const pullWorkouts = (userId: string) =>
  import('@/lib/nexusRecovery').then((m) => m.pullWorkoutsFromCloud(useProgramStore.getState().exercises, userId))
    .then((logs) => { markPulled(userId); return logs; });

// v1.18.1 (LimeLog#85) — the recovery pull, once per sign-in rather than once
// per launch (see lib/recoveryGate.ts). Module scope, not a ref, so the dev
// StrictMode remount does not pull twice.
// v1.18.1 (LimeLog#88) — and only into local data that is that account's. The
// auth paths take the data up before they set the account, so this holds
// unless the previous account's data could not be cleared (accountOwner.ts):
// then the pull waits, unspent, until a retry clears it.
const recoveryGate = createRecoveryGate({
  read: () => useNexusStore.getState(),
  pull: pullWorkouts,
  apply: (logs) =>
    readOwner() === useNexusStore.getState().userId ? useLogStore.getState().recoverSessions(logs) : 0,
  ready: (userId) => readOwner() === userId,
});

// v1.22 (limelog#124) - body metrics come back the same way, once per
// sign-in, into the same owner's data only. Its own gate, so a failure of one
// pull does not hold the other back.
const bodyRecoveryGate = createRecoveryGate<BodyMetric[]>({
  read: () => useNexusStore.getState(),
  pull: (userId) => import('@/lib/nexusRecovery').then((m) => m.pullBodyMetricsFromCloud(userId)),
  apply: (rows) =>
    readOwner() === useNexusStore.getState().userId ? useBodyMetricsStore.getState().recoverMetrics(rows) : 0,
  ready: (userId) => readOwner() === userId,
  what: 'body metric',
});

// v1.20 (LimeLog#110) — live sync: hints to NCC and the user's other devices
// after each push, and a workout pull when another device finishes one. Runs
// for the same account the recovery gate trusts (see lib/liveSync.ts); the
// engine loads on demand.
const liveSync = createLiveSync({
  read: () => useNexusStore.getState(),
  ready: (userId) => readOwner() === userId,
  pull: pullWorkouts,
  apply: (logs) =>
    readOwner() === useNexusStore.getState().userId ? useLogStore.getState().recoverSessions(logs) : 0,
  load: () => import('@/lib/liveEngine'),
  onPushed,
});

/** v1.22 (limecore#127) — deep links (launcher shortcuts, the rest-timer
 *  notification, NCC) navigate once the router is up; one that came while the
 *  sign-in screen showed waits for it (lib/deepLinks.ts). */
function DeepLinkBridge() {
  const navigate = useNavigate();
  useEffect(() => onDeepLink((route) => navigate(route)), [navigate]);
  return null;
}

initDeepLinks();

// v1.22 (limecore#127): Skip / +30 s on the rest notification, including a
// tap that launched the app. Native only; the module loads on demand.
if (Capacitor.isNativePlatform()) void import('@/lib/restNotification').then((m) => m.initRestActions());

/**
 * Subscribes to action-button taps on workout reminders and routes the user
 * to /today (where the "Start session" button is). Lives inside <BrowserRouter>
 * so useNavigate() works; a bare module-level listener would have no router
 * context when the app cold-starts from a notification tap. The handler is
 * a no-op if the listener fires before navigation is ready — Capacitor
 * replays the deferred event after `load()`, so the route lands either way.
 */
function NotificationActionBridge() {
  const navigate = useNavigate();
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let handle: { remove: () => void } | null = null;
    void (async () => {
      handle = await LocalNotifications.addListener(
        'localNotificationActionPerformed',
        (event: { actionId: string }) => {
          // actionId === 'tap' for the plain notification body tap, our
          // custom WORKOUT_ACTION_START for the explicit button. Both
          // surface the user on /today; the page's auto-route to
          // /workout/:logId handles the rest.
          if (
            event.actionId === WORKOUT_ACTION_START ||
            event.actionId === 'tap'
          ) {
            navigate('/today');
          }
        },
      );
    })();
    return () => {
      handle?.remove();
    };
  }, [navigate]);
  return null;
}

export default function App() {
  const { t, i18n } = useTranslation();
  const { activeProgram } = useProgramStore();
  // v1.18.1 (LimeLog#94) — the gates below key on the account id, which is
  // set only with a session. `userEmail` is also set by a sign-up still
  // waiting for its code, and keying on it took that sign-up off the
  // sign-in screen (and its code step) into the views.
  const userId = useNexusStore((s) => s.userId);
  const sessionUnverified = useNexusStore((s) => s.sessionUnverified);
  const guestAsking = useNexusStore((s) => s.guestDataAsk !== null);
  const isNexusConfigured = useNexusStore((s) => s.configured);
  // v1.18.1 (LimeLog#94) — whether the local data is the signed-in
  // account's yet; until it is, the views below are not rendered.
  const dataReady = useDataReady();

  const recovering = useSyncExternalStore(subscribeRecovery, isRecoveryPending);

  // Auth-gate state: whether the first-launch screen should be shown.
  // `null` while the guest-mode flag and the nexusStore are both still
  // resolving — render a splash to avoid flashing the auth screen for
  // returning users.
  const [guestMode, setGuestModeState] = useState<boolean | null>(null);
  const [nexusInitialized, setNexusInitialized] = useState(false);

  // v1.7 — first-run onboarding. Shown after the auth gate when the user has
  // no logged sessions yet and hasn't already completed/skipped onboarding.
  // logStore hydrates synchronously from localStorage, so sessionLogs is
  // populated on first render. `onboarded` flips when the wizard finishes.
  const sessionCount = useLogStore((s) => s.sessionLogs.length);
  const [onboarded, setOnboardedState] = useState<boolean>(() => isOnboarded());
  const [onboardChecked, setOnboardChecked] = useState(false);

  // v1.10 - ask the ACCOUNT whether onboarding is already done, not just this
  // device. Keyed on the account (userEmail until v1.18.1, LimeLog#94: the
  // id, set only with a session) rather than nexusInitialized because it must
  // re-run when the user actually changes, not only on first init. Gated
  // behind `onboardChecked` so a signed-in user never sees a frame of the
  // wizard before the answer lands (offline with no local "done" it is shown
  // at once, LimeLog#69); signed out it resolves immediately, because there
  // is no account to ask.
  useEffect(() => {
    if (!nexusInitialized) return;
    if (!userId) { setOnboardChecked(true); return; }
    let cancelled = false;
    // v1.18.1 (LimeLog#69) — offline with no local "done", the answer would
    // end 'unknown' and fall back to the local flag anyway, after up to ~50 s
    // of auth-js retries. Decide now; the ask below can still turn it off.
    setOnboardChecked(canAnswerLocallyNow());
    // v1.18.1 (LimeLog#82) — a definite "no" now turns it off as well. This
    // state was read once at launch, so the next person signing in on the
    // same launch kept the previous person's "done". An answer that could not
    // be had ('unknown') changes nothing: the wizard is never shown on
    // uncertainty.
    void hydrateOnboardedFromCloud().then((answer) => {
      if (cancelled) return;
      if (answer !== 'unknown') setOnboardedState(answer === 'yes');
      setOnboardChecked(true);
    });
    return () => { cancelled = true; };
  }, [userId, nexusInitialized]);

  // One-time channel creation + nexusStore init. init() sets userEmail to its
  // restored value before it resolves; we set nexusInitialized after that so
  // the gate below doesn't show the auth screen mid-restore. (It was getUser()
  // until v1.13 — a network round trip standing between a returning user and
  // their own app. v1.19 — LL#64: with a session in storage init() resolves
  // from storage alone, and getSession() finishes in the background.)
  // The channel setup is not awaited here; scheduleWorkoutReminders awaits it
  // (v1.19 — LL#63).
  useEffect(() => {
    void notifications().then((m) => m.setupNotificationChannel());
    void (async () => {
      const guest = await isGuestMode();
      setGuestModeState(guest);
      await useNexusStore.getState().init();
      setNexusInitialized(true);
    })();
  }, []);

  // Listen for guest-mode flag changes triggered by FirstLaunchAuth (set)
  // or sign-out (clear). The Preferences plugin doesn't emit changes
  // natively, so callers dispatch this CustomEvent to re-trigger the gate.
  useEffect(() => {
    const onGuestChange = () => {
      void (async () => {
        const guest = await isGuestMode();
        setGuestModeState(guest);
      })();
    };
    window.addEventListener('limelog:guest-mode-changed', onGuestChange);
    return () => window.removeEventListener('limelog:guest-mode-changed', onGuestChange);
  }, []);

  // Drain Nexus queue when the device comes back online
  useEffect(() => {
    function onOnline() {
      const nexus = useNexusStore.getState();
      if (nexus.configured && nexus.syncEnabled && nexus.userEmail) {
        void nexus.retryPending();
      }
    }
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  // v1.7 (BUG-6) — recovery hydrate. After Nexus init resolves with a
  // signed-in user, pull cloud workouts and reinstate any whose id is missing
  // locally (skipping tombstoned discards). This is the ONLY read of workout
  // data LimeLog performs, and it only refills genuine gaps — a reinstall / new
  // device / lost-data situation gets its pushed history back instead of it
  // being stranded in the cloud. Fire-and-forget; never blocks the UI.
  //
  // v1.19 — LL#64: waits for `sessionUnverified` to clear, so an offline
  // start that opened on the stored session (expired token) does not spend
  // the pull before the session is confirmed. It is not a network check:
  // offline with a still-valid token, auth-js confirms the session at once,
  // and the pull runs, fails and is not retried until the next sign-in.
  //
  // v1.18.1 (LimeLog#85) — once per sign-in, not once per launch: a sign-out
  // wipes the local history, and the next sign-in pulls it back. Driven by a
  // store subscription rather than effect deps, which sees every change (a
  // sign-out and a sign-in batched into one render would look like nothing
  // happened). The onboarding gate below needs nothing new: it reads
  // `sessionCount` live, so a pull that lands while the wizard is up for
  // empty logs takes it away, as on a first launch.
  useEffect(() => {
    if (!nexusInitialized) return;
    recoveryGate.evaluate();
    bodyRecoveryGate.evaluate();
    liveSync.evaluate();
    return useNexusStore.subscribe(() => {
      recoveryGate.evaluate();
      bodyRecoveryGate.evaluate();
      liveSync.evaluate();
    });
  }, [nexusInitialized]);

  // v1.18.1 (LimeLog#94) — not held for the take-over (DataHold below): the
  // reminders come from the program store, which is device configuration
  // that no clear removes (accountWipe.ts), not the previous account's data.
  //
  // Re-schedule whenever the active program changes. Pass the exercise
  // library so the notification body can preview the first few exercises
  // by display name (the SessionExercise FK only carries exerciseId).
  // Library is read at effect-fire time so a new exercise added later
  // surfaces on the next program edit.
  //
  // v1.18.1 (LimeLog#73): the active phase's sessions only, the ones Today
  // offers. Every phase's were scheduled, so a day with no session in the
  // current phase still got a reminder, sometimes under another phase's
  // session name.
  //
  // Also re-run on a language change (LimeLog#75). A reminder is built in the
  // language of the moment it is scheduled, and the channel name and the
  // "Start session" button are registered with Android the same way, so those
  // are registered again first (at launch setupNotificationChannel does it).
  //
  // v1.19 — LL#63: and on every resume. Each reminder is a one-shot alarm for
  // the next occurrence now, so something has to arm the week after it fires.
  // Mount covers a cold start, but tapping the reminder usually RESUMES a
  // backgrounded app rather than starting one, and nothing else re-ran this.
  // The resume path never prompts for permission (see the option's comment).
  const exerciseLibrary = useProgramStore((s) => s.exercises);
  const labelledIn = useRef(i18n.language);
  useEffect(() => {
    const sessions = phaseSessions(activeProgram, resolvePhase(activeProgram).current?.id);
    void (async () => {
      if (labelledIn.current !== i18n.language) {
        labelledIn.current = i18n.language;
        await (await notifications()).labelNotifications().catch(() => { /* best-effort, as at launch */ });
      }
      await (await notifications()).scheduleWorkoutReminders(sessions, exerciseLibrary);
    })();
    if (!Capacitor.isNativePlatform()) return;
    const handle = CapacitorApp.addListener('resume', () => {
      void notifications().then((m) => m.scheduleWorkoutReminders(sessions, exerciseLibrary, { prompt: false }));
    });
    return () => {
      void handle.then((h) => h.remove());
    };
  }, [activeProgram, exerciseLibrary, i18n.language]);

  // v1.22 (limelog#125, #136) — a camera photo or an export picked while
  // Android killed LimeLog comes back only as this event (lib/restoredResult.ts
  // has why). Capacitor holds it until a listener attaches, so attaching here
  // at start is in time; the handler loads on demand.
  const confirm = useConfirm();
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const handle = CapacitorApp.addListener('appRestoredResult', (e) => {
      void import('@/lib/restoredResult').then(async (m) => {
        const out = await m.handleRestoredResult(e);
        if (!out) return;
        const message =
          out.kind === 'photoSaved' ? t('body.photoRestored', { date: formatDayKey(out.date) })
            : out.kind === 'photoFailed' ? t('body.photoRestoreFailed')
              : t('settings.exportInterrupted');
        await confirm({ message, notice: true, destructive: false, confirmLabel: t('common.close') });
      });
    });
    return () => {
      void handle.then((h) => h.remove());
    };
  }, [confirm, t]);

  // v2.1: "storage is full" in LimeLog's own dialog, once, not the browser's.
  useEffect(() => {
    let open = false;
    onStorageFull(() => {
      if (open) return;
      open = true;
      void confirm({ message: t('common.storageFull'), notice: true, destructive: false, confirmLabel: t('common.close') })
        .finally(() => { open = false; });
    });
    return () => onStorageFull(null);
  }, [confirm, t]);

  // Auth gate: show the first-launch screen on a fresh install (no email,
  // not in guest mode). Skipped when Supabase isn't configured (env vars
  // absent — local-only build) because there's no point asking for an
  // account that can never be created. Skipped during the initial state
  // resolution to avoid a one-frame flash for returning users.
  //
  // v1.13 — `sessionUnverified` is the third state this gate was missing. It
  // used to have only "signed in" and "not signed in", so a launch that could
  // not REACH the server to find out landed in the second one and showed the
  // sign-in screen to someone who had never signed out. The app is local-first;
  // everything except sync works without a confirmed session, so the right
  // behaviour while the answer is unknown is to open the app and let the
  // auto-refresh resolve it — onAuthStateChange clears the flag either way.
  const isResolving = guestMode === null || !nexusInitialized;
  //
  // v1.18.1 (LimeLog#94) — and with no account signed in while the local data
  // is still an account's ('held': a sign-out whose clear failed), guest mode
  // or not: signing in as it keeps it, "Continue as guest" asks first.
  const shouldShowAuth =
    !isResolving &&
    showsSignIn({ userId, sessionUnverified, guestMode: Boolean(guestMode), configured: isNexusConfigured, readiness: dataReady });

  const splash = (
    <div className="fla-splash">
      <div className="fla-splash-text">{t('common.loading')}</div>
    </div>
  );

  if (isResolving) return splash;

  if (shouldShowAuth) {
    return (
      <Suspense fallback={splash}>
        <FirstLaunchAuth
          onContinue={() => {
            // FirstLaunchAuth's actions (set guest flag or trigger sign-in)
            // dispatch the limelog:guest-mode-changed event OR fire the
            // nexusStore auth listener. Either path flips the gate on the
            // next render. The explicit onContinue is a belt-and-suspenders
            // re-read of the guest flag in case Capacitor's Preferences write
            // landed after the event but before our listener was wired.
            void (async () => {
              const guest = await isGuestMode();
              setGuestModeState(guest);
            })();
          }}
        />
      </Suspense>
    );
  }

  // limecore#147 — signed in by a password reset: the new password comes before
  // anything else, or the next device is locked out again.
  if (recovering && userId) return <Suspense fallback={splash}><SetPasswordScreen /></Suspense>;

  // v1.18.1 (LimeLog#94) — it is not yet known whose the local data is (the
  // owner record is still being read), or it is still the previous account's
  // (its clear failed): a holding screen instead of the views, which would
  // show that account's logs, body metrics, photos and records. Before the
  // onboarding gate, which counts those logs.
  if (dataReady === 'pending' || dataReady === 'waiting') return <DataHold state={dataReady} />;

  // Onboarding gate — only after auth is satisfied, for a genuinely fresh
  // user (no sessions logged). Skipping or finishing sets the persisted flag.
  if (!onboarded && sessionCount === 0 && onboardChecked) {
    return (
      <Suspense fallback={null}>
        <OnboardingFlow
          onDone={() => {
            setOnboarded(); // belt-and-suspenders; the flow already persists it
            void markOnboardedCloud();
            setOnboardedState(true);
          }}
        />
      </Suspense>
    );
  }

  return (
    <BrowserRouter>
      <NotificationActionBridge />
      <DeepLinkBridge />
      {/* Pages are lazy chunks (limecore#13). This boundary covers the
          fullscreen workout view; Layout has its own around <Outlet /> so the
          bottom nav stays put while a page loads. */}
      <Suspense fallback={null}>
        <Routes>
          {/* Fullscreen workout view — outside Layout so the bottom nav is hidden */}
          <Route path="/workout/:logId" element={<WorkoutPage />} />
          <Route path="/signin" element={<SignInRoute />} />

          <Route element={<Layout />}>
            <Route index element={<Navigate to="/today" replace />} />
            <Route path="/today" element={<TodayPage />} />
            <Route path="/program" element={<ProgramPage />} />
            <Route path="/library" element={<LibraryPage />} />
            <Route path="/progress" element={<ProgressPage />} />
            <Route path="/body" element={<BodyMetricsPage />} />
            <Route path="/profile" element={<ProfilePage />} />
          </Route>
        </Routes>
      </Suspense>
      {/* v1.6 — global PR celebration; mounted outside Routes so it survives
          the post-finish navigate('/today'). */}
      <OptionalChunk>
        <PRCelebrationModal />
      </OptionalChunk>
      {/* Item 8 — asks once per account, inside the account-age window only.
          Non-blocking by design; see the component. */}
      <OptionalChunk>
        <ReferralPrompt />
      </OptionalChunk>
      <OptionalChunk>
        <ConsentPrompt />
      </OptionalChunk>
      {/* v1.22 (limecore#91) — the health-data consent, asked once. */}
      <OptionalChunk>
        <HealthConsentPrompt />
      </OptionalChunk>
      <OptionalChunk>
        <PendingDeletionBanner />
      </OptionalChunk>
      {guestAsking && (
        <OptionalChunk>
          <GuestDataPrompt />
        </OptionalChunk>
      )}
    </BrowserRouter>
  );
}
