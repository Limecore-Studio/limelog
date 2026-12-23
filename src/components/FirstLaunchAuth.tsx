// First-launch sign-in screen for LimeLog. Replaces the buried-in-Settings
// auth flow with an upfront affordance: sign in to enable Nexus sync, or
// continue locally without an account.
//
// One screen at a time (limecore#147): welcome, then sign in or create account,
// the emailed code, and a password reset. The ways in keep the suite's order:
// Nexus (only when NCC has a session on this device), Google, email, guest.

import { useState, useEffect, useRef, useCallback, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { useNexusStore } from '@/store/nexusStore';
import { supabase } from '@/lib/supabase';
import { LINK_FAILED_EVENT, oauthRedirect, takeExpiredLink } from '@/lib/oauth';
import { isOnboarded } from '@/lib/onboarding';
import { beginRecovery, endRecovery } from '@/lib/passwordRecovery';
import { withCaptcha } from '@/lib/captcha';
import { openNexus, nexusErrorKey } from '@/lib/suiteSso';
import { askNexusSwitch } from '@/components/nexusSwitchAsk';
import { setGuestMode } from '@/lib/guestMode';
import { translateAuthError } from '@/lib/authErrors';
import { meetsPasswordRule } from '@/lib/passwordPolicy';
import { PasswordChecklist } from '@/components/PasswordChecklist';
import { useConfirm } from '@/components/confirmContext';
import { useLogStore } from '@/store/logStore';
import { AgeNote, Field, GuestRow, Head, LinkBtn, Msg, SignInPage, Submit, Swap, Way, WithEmail } from '@/components/signin/SignInUI';
import { focusProblem, looksLikeEmail } from '@/components/signin/signInForm';

/** v1.22 (limecore#99) — the held prompt is shown to whoever holds the
 *  device, so the previous owner's address is masked: enough for the owner
 *  to recognise it, not to read it. `emil@example.com` → `e•••@example.com`. */
function maskEmail(email: string): string {
  const at = email.indexOf('@');
  if (at < 1) return '•••';
  return `${email[0]}•••${email.slice(at)}`;
}

// AUTH-2 — confirmation-code bounds, ported from StudyDesk's AuthGate.
//
// Supabase's Mailer OTP Length is a project setting with a documented 6-10
// range, and this project emits 8. The whole range is accepted on purpose:
// StudyDesk's first version assumed 6, which left the field physically unable
// to hold a valid code (fixed in 1.6.2), and pinning it to 8 would only defer
// the same failure to the next settings change.
const OTP_MIN = 6;
const OTP_MAX = 10;

const RESEND_COOLDOWN_S = 60;

const SuiteSsoProbe = registerPlugin<{
  getNexusSession(): Promise<{ available: boolean; reason?: string }>;
}>('SuiteSso');

type Screen = 'welcome' | 'signin' | 'create' | 'code' | 'reset' | 'resetcode';
type Problems = Partial<Record<'email' | 'password' | 'code', string | true>>;

interface FirstLaunchAuthProps {
  /** Called after the user picks any option that resolves to "let me in" —
   *  either a successful sign-in OR tapping Continue as Guest. The parent
   *  (App.tsx) re-evaluates its gate after this fires. */
  onContinue: () => void;
  /** Opened from Settings (limelog#352): the welcome screen then has a back
   *  button and no "Continue as guest". */
  onClose?: () => void;
}

export function FirstLaunchAuth({ onContinue, onClose }: FirstLaunchAuthProps) {
  const { t } = useTranslation();
  const { signIn, signUp, signInWithGoogle, continueAsGuest, continueWithNexus, syncEnabled, configured, loading: storeLoading } =
    useNexusStore();
  const confirm = useConfirm();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  // Decides the welcome ("Welcome back" for someone who has been here) and where
  // "Continue with email" goes: Create account on a first run, else Sign in.
  const [returning] = useState(isOnboarded);
  const [screen, setScreen] = useState<Screen>('welcome');
  const [bad, setBad] = useState<Problems>({});
  const form = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pwFlag, setPwFlag] = useState(false); // limecore#73: a submit failed on the rule
  const [nexusAvailable, setNexusAvailable] = useState(false);
  // limecore#101: NCC's published session has expired; it needs one launch.
  const [nexusStale, setNexusStale] = useState(false);
  // What is running; its own button shows it, the others wait.
  const [busy, setBusy] = useState<'' | 'nexus' | 'google' | 'form' | 'resend'>('');
  const [otpCode, setOtpCode] = useState('');
  const [info, setInfo] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);

  function clear() { setError(null); setInfo(null); setBad({}); }
  function go(next: Screen) {
    clear();
    setPwFlag(false);
    setOtpCode('');
    setScreen(next);
  }
  // Every press lands and says what is missing; the button is never disabled
  // for an incomplete form.
  function refuse(problems: Problems): boolean {
    if (!Object.keys(problems).length) return false;
    setBad(problems);
    focusProblem(form.current);
    return true;
  }

  // Probe NCC's SessionContentProvider on mount. Silent on failure: when NCC
  // isn't installed or there's no published session, the affordance just
  // doesn't render. See NexusSyncCard for the symmetric probe in Settings.
  const probeNexus = useCallback(async () => {
    try {
      setNexusAvailable((await SuiteSsoProbe.getNexusSession()).available);
    } catch {
      /* fall through to Google/email path */
    }
  }, []);
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    void probeNexus();
    // Back from Nexus (limecore#101), or from installing it: ask again, and
    // offer "Continue with Nexus" in place of "Open Nexus".
    const sub = CapacitorApp.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) return;
      setNexusStale(false);
      void probeNexus();
    });
    return () => { void sub.then((l) => l.remove()); };
  }, [probeNexus]);

  // A link that brought no session. An expired one is named on any screen, also
  // after a restart (limelog#352). A cancelled Google sign-in fires this too,
  // and needs no words outside the reset screens.
  const resetting = screen === 'reset' || screen === 'resetcode';
  useEffect(() => {
    const onFailed = (event?: Event) => {
      if (takeExpiredLink() || (event && resetting)) setError(t('si.errLink'));
    };
    onFailed();
    window.addEventListener(LINK_FAILED_EVENT, onFailed);
    return () => window.removeEventListener(LINK_FAILED_EVENT, onFailed);
  }, [resetting, t]);

  // With nobody signed in, a reset left open earlier has no session to finish
  // it, and must not catch the next ordinary sign-in. Not while the session is
  // unverified: there may be one that could not be read for want of a network.
  useEffect(() => {
    const { userId, sessionUnverified } = useNexusStore.getState();
    if (!userId && !sessionUnverified) endRecovery();
  }, []);

  // AUTH-2 — resend cooldown. An interval rather than a timeout chain, so a
  // re-render can't orphan a pending tick; it clears itself when it hits 0.
  useEffect(() => {
    if (resendIn <= 0) return;
    const id = setInterval(() => setResendIn((s) => (s <= 1 ? 0 : s - 1)), 1000);
    return () => clearInterval(id);
  }, [resendIn]);

  async function handleNexus() {
    clear();
    setBusy('nexus');
    try {
      // v1.21.1 (LimeLog#138) — a different NCC account is asked about first.
      const result = await continueWithNexus((held) => askNexusSwitch(held, { t, confirm, syncEnabled }));
      setNexusStale(result.reason === 'nexus-stale');
      if (!result.ok) {
        if (result.reason !== 'nexus-stale' && result.reason !== 'cancelled') {
          setError(t(nexusErrorKey(result.reason)));
        }
        setBusy('');
        return;
      }
      // nexusStore's auth-state listener fires; App.tsx re-evaluates and
      // routes away from this screen on its own. Clear guest flag too in
      // case the user was in guest mode and is now upgrading.
      await setGuestMode(false);
      onContinue();
    } catch (err) {
      setError(translateAuthError(err as Error, t));
      setBusy('');
    }
  }

  async function handleGoogle() {
    clear();
    setBusy('google');
    try {
      // v1.1 — UI/UX review #12: do NOT clear guestMode here. signInWithGoogle
      // kicks off an OAuth round-trip that the user can abort by closing the
      // Chrome Custom Tab. If we cleared the flag pre-emptively and they
      // aborted, they'd lose their guest-mode state with no completed sign-in
      // to replace it. Instead, let the success path handle it — nexusStore's
      // onAuthStateChange fires SIGNED_IN when the OAuth completes, and the
      // session-driven re-render takes care of leaving FirstLaunchAuth. The
      // guest flag only really matters when there's no session; once we have
      // one, the gate ignores it.
      await signInWithGoogle();
    } catch (err) {
      setError(translateAuthError(err as Error, t));
    } finally {
      setBusy('');
    }
  }

  async function handleEmail(e: FormEvent) {
    e.preventDefault();
    clear();
    const creating = screen === 'create';
    const problems: Problems = {};
    if (!looksLikeEmail(email)) problems.email = t('si.errEmail');
    // v1.20 (limecore#73) — name the rule here rather than send a password the
    // server will refuse. The checklist marks what is still missing.
    if (creating && !meetsPasswordRule(password)) { setPwFlag(true); problems.password = true; }
    if (!creating && !password) problems.password = t('si.errPassword');
    if (refuse(problems)) return;
    setBusy('form');
    try {
      if (!creating) {
        await signIn(email.trim(), password);
      } else {
        const { needsConfirmation } = await signUp(email.trim(), password);
        if (needsConfirmation) {
          // AUTH-2 — no session yet, so no auth-state change is coming. Show
          // the code step instead of leaving the user on a form that looks
          // like it did nothing.
          setPassword('');
          go('code');
          return;
        }
      }
      await setGuestMode(false);
      setPassword('');
      // onAuthStateChange in nexusStore drives the parent re-render.
    } catch (err) {
      setError(translateAuthError(err as Error, t));
    } finally {
      setBusy('');
    }
  }

  async function handleVerify(e: FormEvent) {
    e.preventDefault();
    clear();
    const token = otpCode.replace(/\D/g, '');
    // Lower bound, not an exact length — see OTP_MIN.
    if (token.length < OTP_MIN) {
      refuse({ code: t('auth.errOtpLength') });
      return;
    }
    setBusy('form');
    try {
      const { error: err } = await supabase.auth.verifyOtp({
        email: email.trim(),
        token,
        type: 'signup',
      });
      if (err) throw err;
      await setGuestMode(false);
      // Success fires onAuthStateChange, which drives the parent re-render.
    } catch (err) {
      refuse({ code: translateAuthError(err as Error, t) ?? t('auth.errOtp') });
    } finally {
      setBusy('');
    }
  }

  async function handleResend() {
    if (resendIn > 0 || busy) return;
    clear();
    setBusy('resend');
    try {
      const { error: err } = await withCaptcha((captchaToken) =>
        supabase.auth.resend({ type: 'signup', email: email.trim(), options: { captchaToken } }));
      if (err) throw err;
      setInfo(t('si.codeResent'));
    } catch (err) {
      setError(translateAuthError(err as Error, t) ?? t('auth.errOtpResend'));
    } finally {
      // Cooldown starts either way: the usual cause of a failure here is
      // having hit the server-side send interval, and re-enabling the button
      // immediately just invites the same error again.
      setResendIn(RESEND_COOLDOWN_S);
      setBusy('');
    }
  }

  // ── Forgotten password (limecore#147) ──
  // The email carries a code and a link off one token. The link comes back
  // through lib/oauth.ts's listener; both end on SetPasswordScreen, because the
  // recovery flag (lib/passwordRecovery.ts) is up when the session arrives.
  async function handleResetRequest(e?: FormEvent) {
    e?.preventDefault();
    const again = screen === 'resetcode';
    if (busy || (again && resendIn > 0)) return;
    clear();
    if (!looksLikeEmail(email)) { refuse({ email: t('si.errEmail') }); return; }
    setBusy(again ? 'resend' : 'form');
    try {
      const { error: err } = await withCaptcha((captchaToken) =>
        supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: oauthRedirect(), captchaToken }));
      if (err) throw err;
      go('resetcode');
      if (again) setInfo(t('si.codeResent'));
      setResendIn(RESEND_COOLDOWN_S);
    } catch (err) {
      setError(translateAuthError(err as Error, t) ?? t('si.errReset'));
      if (again) setResendIn(RESEND_COOLDOWN_S);
    } finally {
      setBusy('');
    }
  }

  async function handleResetVerify(e: FormEvent) {
    e.preventDefault();
    clear();
    const token = otpCode.replace(/\D/g, '');
    if (token.length < OTP_MIN) { refuse({ code: t('auth.errOtpLength') }); return; }
    setBusy('form');
    // Before the call: a verified code IS a sign-in, and App.tsx has replaced
    // this screen by the time the call returns.
    beginRecovery();
    try {
      const { error: err } = await supabase.auth.verifyOtp({ email: email.trim(), token, type: 'recovery' });
      if (err) throw err;
    } catch (err) {
      endRecovery();
      refuse({ code: translateAuthError(err as Error, t) ?? t('auth.errOtp') });
    } finally {
      setBusy('');
    }
  }

  // v1.18.1 (LimeLog#91) — after a session that ended without a sign-out the
  // local data is still that account's, so a guest would see it and add to
  // it. The store asks through this first; Continue clears it as a sign-out
  // does, Cancel stays here. The sentences are the sign-out confirm's
  // (NexusSyncCard), so the two say the same about what is lost.
  async function handleGuest() {
    setError(null);
    // v1.18.1 (LimeLog#94) — a clear that failed rejects with what to show.
    const entered = await continueAsGuest(async (held) => {
      const parts = [
        held.email ? t('auth.guestHeldEmail', { email: maskEmail(held.email) }) : t('auth.guestHeldAccount'),
        t('auth.guestHeldRemove'),
      ];
      if (held.unsynced > 0) parts.push(t('sync.signOutUnsynced', { count: held.unsynced }));
      if (!syncEnabled && useLogStore.getState().sessionLogs.length > 0) parts.push(t('sync.signOutSyncOff'));
      // Loaded here rather than at launch (LimeLog#70): this confirm is the
      // sign-in screen's only use of the photo index.
      const { listPhotos } = await import('@/lib/progressPhotos');
      const photos = listPhotos().length;
      if (photos > 0) parts.push(t('sync.signOutPhotos', { count: photos }));
      return confirm({ title: t('auth.guestHeldTitle'), message: parts.join(' '), confirmLabel: t('auth.guest') });
    }).catch((e: unknown) => {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    });
    if (entered) onContinue();
  }

  const waiting = !!busy || storeLoading;
  const messages = <>{error && <Msg kind="error">{error}</Msg>}{info && <Msg kind="info">{info}</Msg>}</>;
  const field = (name: keyof Problems, set: (v: string) => void) => {
    const problem = bad[name];
    return {
      disabled: busy === 'form',
      error: typeof problem === 'string' ? problem : '',
      onChange: (v: string) => { set(v); setError(null); setBad((b) => ({ ...b, [name]: '' })); },
    };
  };
  const emailField = <Field label={t('auth.emailLabel')} type="email" name="email" autoComplete="email" value={email} {...field('email', (v) => setEmail(v.trim()))} />;
  const codeField = (helper: ReactNode) => (
    <Field code label={t('si.codeLabel')} helper={helper} inputMode="numeric" autoComplete="one-time-code" value={otpCode}
      {...field('code', (v) => setOtpCode(v.replace(/\D/g, '').slice(0, OTP_MAX)))} />
  );
  const resend = (onClick: () => void) => (
    <LinkBtn onClick={onClick} disabled={waiting || resendIn > 0}>
      {resendIn > 0 ? t('si.resendIn', { secs: resendIn }) : t('si.resend')}
    </LinkBtn>
  );

  if (screen === 'signin') {
    return (
      <SignInPage screen={screen} onBack={() => go('welcome')}>
        <Head title={t('si.signinTitle')} />
        <form className="si-form" ref={form} onSubmit={handleEmail} noValidate>
          <div className="si-fields">
            {emailField}
            <div className="si-group si-group--tight">
              <Field label={t('auth.passwordLabel')} type="password" name="password" autoComplete="current-password" value={password} {...field('password', setPassword)} />
              <LinkBtn onClick={() => go('reset')} disabled={waiting}>{t('si.forgot')}</LinkBtn>
            </div>
          </div>
          <div className="si-group">
            {messages}
            <Submit label={t('si.signIn')} busyLabel={t('si.signingIn')} busy={busy === 'form'} disabled={waiting} />
            <Swap question={t('si.newHere')} label={t('si.create')} onClick={() => go('create')} disabled={waiting} />
          </div>
        </form>
      </SignInPage>
    );
  }

  if (screen === 'create') {
    return (
      <SignInPage screen={screen} onBack={() => go('welcome')}>
        <Head title={t('si.create')} />
        <form className="si-form" ref={form} onSubmit={handleEmail} noValidate>
          <div className="si-fields">
            {emailField}
            <div className="si-group">
              <Field label={t('auth.passwordLabel')} type="password" name="password" autoComplete="new-password" value={password}
                rules="fla-pw-rules" {...field('password', setPassword)} aria-invalid={bad.password ? true : undefined} />
              <PasswordChecklist id="fla-pw-rules" password={password} flagMissing={pwFlag} />
            </div>
          </div>
          <div className="si-group">
            <AgeNote />
            {messages}
            <Submit label={t('si.create')} busyLabel={t('si.creating')} busy={busy === 'form'} disabled={waiting} />
            <Swap question={t('si.have')} label={t('si.signIn')} onClick={() => go('signin')} disabled={waiting} />
          </div>
        </form>
      </SignInPage>
    );
  }

  // AUTH-2 — the emailed link is not replaced. The installed Supabase template
  // carries a link and a code off the same token, so this is a second way
  // through and mail already sitting in an inbox keeps working.
  if (screen === 'code') {
    return (
      <SignInPage screen={screen} onBack={() => go('create')}>
        <Head title={t('si.codeTitle')}><WithEmail k="si.codeSent" email={email} /></Head>
        <form className="si-form" ref={form} onSubmit={handleVerify} noValidate>
          {codeField(t('si.codeValid'))}
          <div className="si-group">
            {messages}
            <Submit label={t('si.confirm')} busy={busy === 'form'} disabled={waiting} />
            {resend(() => void handleResend())}
          </div>
        </form>
      </SignInPage>
    );
  }

  if (screen === 'reset') {
    return (
      <SignInPage screen={screen} onBack={() => go('signin')}>
        <Head title={t('si.resetTitle')}>{t('si.resetLine')}</Head>
        <form className="si-form" ref={form} onSubmit={handleResetRequest} noValidate>
          {emailField}
          <div className="si-group">
            {messages}
            <Submit label={t('si.sendCode')} busy={busy === 'form'} disabled={waiting} />
          </div>
        </form>
      </SignInPage>
    );
  }

  if (screen === 'resetcode') {
    return (
      <SignInPage screen={screen} onBack={() => go('reset')}>
        <Head title={t('si.codeTitle')}><WithEmail k="si.resetSent" email={email} /></Head>
        <form className="si-form" ref={form} onSubmit={handleResetVerify} noValidate>
          {codeField(`${t('si.codeValid')} ${t('si.resetLink')}`)}
          <div className="si-group">
            {messages}
            <Submit label={t('si.continue')} busy={busy === 'form'} disabled={waiting} />
            {resend(() => void handleResetRequest())}
          </div>
        </form>
      </SignInPage>
    );
  }

  return (
    <SignInPage screen={screen} welcome returning={returning} onBack={onClose}>
      <div className="si-ways">
        {messages}
        {!configured && <Msg kind="info">{t('auth.notConfigured')}</Msg>}
        {nexusAvailable && (nexusStale ? (
          <>
            <Msg kind="info">{t('auth.nexusStale')}</Msg>
            <Way kind="nexus" label={t('auth.nexusOpen')} onClick={() => void openNexus()} disabled={waiting} />
          </>
        ) : (
          <Way kind="nexus" label={t('auth.nexus')} onClick={() => void handleNexus()} busy={busy === 'nexus'} disabled={waiting || !configured} />
        ))}
        <Way kind="google" quiet={nexusAvailable} label={t(busy === 'google' ? 'si.googleOpening' : 'auth.google')} onClick={() => void handleGoogle()} busy={busy === 'google'} disabled={waiting || !configured} />
        <Way kind="email" label={t('si.email')} onClick={() => go(returning ? 'signin' : 'create')} disabled={waiting || !configured} />
      </div>
      {/* limelog#355 (LL-10): from Settings there is no guest row; Back is that. */}
      {!onClose && <GuestRow label={t('auth.guest')} line={t('si.guestLine')} onClick={() => void handleGuest()} disabled={waiting} />}
      <AgeNote />
    </SignInPage>
  );
}
