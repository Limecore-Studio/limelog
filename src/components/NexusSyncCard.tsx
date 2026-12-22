import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { useNexusStore } from '@/store/nexusStore';
import { openNexus, nexusErrorKey } from '@/lib/suiteSso';
import { askNexusSwitch } from '@/components/nexusSwitchAsk';
import { Button, Card, Badge } from '@/components/ui';
import { Cloud, CloudOff } from 'lucide-react';
import { ChangeEmail } from '@/components/ChangeEmail';
import { useConfirm } from '@/components/confirmContext';
import { useLogStore } from '@/store/logStore';
import { listPhotos } from '@/lib/progressPhotos';
import { formatTime } from '@/utils/helpers';
import './NexusSyncCard.css';
import { translateAuthError } from '@/lib/authErrors';
import { meetsPasswordRule, PASSWORD_MIN_LENGTH } from '@/lib/passwordPolicy';
import { PasswordChecklist } from '@/components/PasswordChecklist';
import { AgeNote } from '@/components/signin/SignInUI';
import { useUserStore } from '@/store/userStore';
import { Switch } from '@/components/kit/Form';
import { supabase } from '@/lib/supabase';
import { withCaptcha } from '@/lib/captcha';
import { setGuestMode } from '@/lib/guestMode';
import { onBack } from '@/lib/backStack';
import '@/i18n/signinStrings'; // the si.* strings (loaded on demand)

// Inline plugin handle for the "is NCC session available?" probe. We can't
// call inheritFromNexus to probe because that would actually set the
// session; we want to check availability silently first to decide whether
// to render the affordance.
const SuiteSsoProbe = registerPlugin<{
  getNexusSession(): Promise<{ available: boolean; reason?: string }>;
}>('SuiteSso');

// The emailed code, as on the sign-in screens: Supabase allows 6 to 10 digits.
const OTP_MIN = 6;
const OTP_MAX = 10;
const RESEND_COOLDOWN_S = 60;

export function NexusSyncCard() {
  const { t } = useTranslation();
  const {
    configured,
    syncEnabled,
    userEmail,
    userId,
    loading,
    lastError,
    pendingCount,
    outboxStatus,
    lastPushAt,
    signIn,
    signUp,
    signInWithGoogle,
    signOut,
    signOutPending,
    setSyncEnabled,
    retryPending,
    continueWithNexus,
  } = useNexusStore();

  // v1.18.1 (LimeLog#94) — signed in means a session (the account id), as
  // in App.tsx's gate: a sign-up waiting for its code sets the email alone.
  const signedInAs = userId ? userEmail : null;
  // v1.24 polish (limelog#230): the account card leads with the display name,
  // else the email — never the "Athlete" placeholder.
  const profileName = useUserStore((s) => s.profile.name);
  const userName = useNexusStore((s) => s.userName);
  const shownName = (profileName && profileName !== 'Athlete' ? profileName : userName) || signedInAs;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [localError, setLocalError] = useState<string | null>(null);
  const [pwFlag, setPwFlag] = useState(false); // limecore#73: a submit failed on the rule
  // A sign-up waiting for the emailed code (AUTH-2): the address it went to.
  const [confirming, setConfirming] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false); // "sent a new code"
  const [codeBusy, setCodeBusy] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const [retryStatus, setRetryStatus] = useState<string | null>(null);
  const [nexusAvailable, setNexusAvailable] = useState(false);
  // limecore#101: NCC's published session has expired; it needs one launch.
  const [nexusStale, setNexusStale] = useState(false);
  const confirm = useConfirm();

  // v1.18.1 (LimeLog#66): sign-out wipes this device's workouts, body
  // measurements and progress photos (shared-device privacy). Photos are never
  // uploaded, and with sync off nothing is, so one tap could delete what
  // exists nowhere else. Say what will be lost, and ask.
  async function handleSignOut() {
    const parts = [t('sync.signOutConfirm')];
    // Queued changes are counted whatever the sync setting: body metrics are
    // queued with sync off too. Workouts are not queued while it is off.
    if (pendingCount > 0) parts.push(t('sync.signOutUnsynced', { count: pendingCount }));
    if (!syncEnabled && useLogStore.getState().sessionLogs.length > 0) parts.push(t('sync.signOutSyncOff'));
    const photos = listPhotos().length;
    if (photos > 0) parts.push(t('sync.signOutPhotos', { count: photos }));
    if (!(await confirm({ message: parts.join(' '), confirmLabel: t('sync.signOut') }))) return;
    try {
      await signOut();
    } catch {
      // signOut does not throw for a server it cannot reach (it signs out
      // here instead); anything else is unexpected and must not escape the
      // click handler.
    }
  }

  // v1.4 — probe NCC's SessionContentProvider on mount. Silent on failure:
  // if NCC isn't installed or signing certs don't match, the affordance
  // simply doesn't render and the user sees the Google/email flow alone.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    if (signedInAs) return; // already signed in; no probe needed
    let cancelled = false;
    void (async () => {
      try {
        const result = await SuiteSsoProbe.getNexusSession();
        if (!cancelled && result.available) setNexusAvailable(true);
      } catch {
        // Plugin missing or errored — fall through to Google/email path.
      }
    })();
    return () => { cancelled = true; };
  }, [signedInAs]);

  async function handleNexus() {
    setLocalError(null);
    try {
      // v1.21.1 (LimeLog#138) — a different NCC account is asked about first.
      const result = await continueWithNexus((held) => askNexusSwitch(held, { t, confirm, syncEnabled }));
      setNexusStale(result.reason === 'nexus-stale');
      if (!result.ok && result.reason !== 'nexus-stale' && result.reason !== 'cancelled') {
        setLocalError(t(nexusErrorKey(result.reason)));
      }
      // On success, nexusStore.init's auth listener takes over.
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLocalError(null);
    // v1.20 (limecore#73) — the rule, named before the server refuses it.
    if (mode === 'signup' && !meetsPasswordRule(password)) {
      setPwFlag(true);
      return;
    }
    try {
      if (mode === 'signin') {
        await signIn(email.trim(), password);
      } else {
        const { needsConfirmation } = await signUp(email.trim(), password);
        // No session yet, so nothing else would happen: ask for the code.
        if (needsConfirmation) setConfirming(email.trim());
      }
      setPassword('');
    } catch (err) {
      // limecore#73 — translated, and a refused password says why (this used
      // to show GoTrue's English text as-is).
      setLocalError(translateAuthError(err as Error, t) ?? String(err));
    }
  }

  function leaveCode() {
    setConfirming(null);
    setCode('');
    setCodeSent(false);
    setLocalError(null);
  }

  // Android Back returns to the form, as on the sign-in screens.
  const awaitingCode = !signedInAs && !!confirming;
  useEffect(() => {
    if (awaitingCode) return onBack(leaveCode);
  }, [awaitingCode]);

  useEffect(() => {
    if (resendIn <= 0) return;
    const id = setTimeout(() => setResendIn(resendIn - 1), 1000);
    return () => clearTimeout(id);
  }, [resendIn]);

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    setLocalError(null);
    setCodeSent(false);
    if (code.length < OTP_MIN) {
      setLocalError(t('auth.errOtpLength'));
      return;
    }
    setCodeBusy(true);
    try {
      const { error } = await supabase.auth.verifyOtp({ email: confirming!, token: code, type: 'signup' });
      if (error) throw error;
      await setGuestMode(false);
      leaveCode(); // the auth listener shows the signed-in card
    } catch (err) {
      setLocalError(translateAuthError(err as Error, t) ?? t('auth.errOtp'));
    } finally {
      setCodeBusy(false);
    }
  }

  async function handleResend() {
    setLocalError(null);
    setCodeSent(false);
    setCodeBusy(true);
    try {
      const { error } = await withCaptcha((captchaToken) =>
        supabase.auth.resend({ type: 'signup', email: confirming!, options: { captchaToken } }));
      if (error) throw error;
      setCodeSent(true);
    } catch (err) {
      setLocalError(translateAuthError(err as Error, t) ?? t('auth.errOtpResend'));
    } finally {
      setResendIn(RESEND_COOLDOWN_S);
      setCodeBusy(false);
    }
  }

  async function handleGoogle() {
    setLocalError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    }
  }

  // v1.18.1 (LimeLog#77) — the retry status, the last-push and error lines
  // and the stuck warning below were still English. (On/Off is translated by
  // the training PR, #79.)
  //
  // v1.18.1 (LimeLog#82) — the two queue lines say "changes", not "workouts":
  // pendingCount is the whole outbox (body metrics, PRs, app opens and
  // deletions as well as workouts), and Retry sends all of it. The calls are
  // the training PR's (#79) word for word, so the two merge cleanly; only the
  // wording of sync.queued / sync.queuedSignedOut differs.
  async function handleRetry() {
    setRetryStatus(t('sync.retrying'));
    const result = await retryPending();
    setRetryStatus(
      result.sent > 0
        ? t('sync.retrySent', { sent: result.sent, count: result.remaining })
        : result.remaining > 0
          ? t('sync.retryRemaining', { count: result.remaining })
          : t('sync.queueEmpty')
    );
    setTimeout(() => setRetryStatus(null), 3000);
  }

  if (!configured) {
    return (
      <Card padding="md">
        <div className="nexus-card__header">
          <CloudOff size={18} />
          <span className="settings-field__label" style={{ margin: 0 }}>{t('sync.title')}</span>
        </div>
        {/* Developer diagnostic: only reachable in a build without Supabase env
            vars, which a released build never is. Left in English deliberately —
            every meaningful token in it is an identifier. i18n-ignore */}
        <p className="nexus-card__hint">
          Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in <code>.env</code>,
          then rebuild to enable.
        </p>
      </Card>
    );
  }

  return (
    <Card padding="md">
      <div className="nexus-card__header">
        <Cloud size={18} />
        <span className="settings-field__label nexus-card__name" style={{ margin: 0 }}>{shownName ?? t('sync.title')}</span>
        {signedInAs && <Badge label={t('sync.connected')} variant="success" />}
      </div>
      {signedInAs && <p className="nexus-card__meta">{t('sync.title')}</p>}

      {signedInAs ? (
        <>
          <p className="nexus-card__signed-in">
            {t('sync.signedInAs')} <strong>{signedInAs}</strong>
          </p>
          {/* v1.17 (limecore#10): email/password accounts only. */}
          <ChangeEmail userEmail={signedInAs} />

          <Switch label={t('sync.autoPush')} checked={syncEnabled} onChange={setSyncEnabled} />

          <div className="nexus-card__row">
            <span className="settings-field__sublabel">
              {pendingCount > 0 ? t('sync.queued', { count: pendingCount }) : t('sync.queueEmpty')}
            </span>
            {pendingCount > 0 && (
              <Button size="sm" variant="secondary" onClick={handleRetry}>
                {t('sync.retryNow')}
              </Button>
            )}
          </div>

          {retryStatus && <p className="nexus-card__status">{retryStatus}</p>}

          {/* v1.2 — richer outbox status. lastPushAt is "intent time" (when the
              user finalized the workout); outbox.lastSuccessAt is "ack time"
              (when Supabase confirmed). Show whichever is most recent for the
              "last push" line, and the stuck warning when items hit MAX_ATTEMPTS. */}
          {(lastPushAt || outboxStatus.lastSuccessAt) && (
            <p className="nexus-card__meta">
              {t('sync.lastPush', { time: formatTime(outboxStatus.lastSuccessAt ?? lastPushAt!) })}
            </p>
          )}

          {outboxStatus.stuck > 0 && (
            <p className="nexus-card__error">
              {t('sync.stuck', { count: outboxStatus.stuck })}
            </p>
          )}

          {lastError && <p className="nexus-card__error">{lastError}</p>}
          {!lastError && outboxStatus.lastError && (
            <p className="nexus-card__error">
              {t('sync.lastError', { error: outboxStatus.lastError })}
            </p>
          )}

          <Button
            size="sm"
            variant="ghost"
            onClick={() => void handleSignOut()}
            disabled={loading || signOutPending}
            className="nexus-card__signout"
          >
            {t('sync.signOut')}
          </Button>
        </>
      ) : confirming ? (
        <form onSubmit={handleVerify} className="nexus-card__form" noValidate>
          <p className="nexus-card__signed-in">{t('si.codeSent', { email: confirming })}</p>
          <label className="settings-field">
            <span className="settings-field__sublabel">{t('si.codeLabel')}</span>
            <input
              type="text"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              dir="ltr"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, OTP_MAX))}
            />
          </label>
          <p className="nexus-card__meta">{t('si.codeValid')}</p>
          {localError && <p className="nexus-card__error" role="alert">{localError}</p>}
          {codeSent && <p className="nexus-card__status" role="status">{t('si.codeResent')}</p>}
          <div className="nexus-card__actions">
            <Button type="submit" variant="primary" size="sm" disabled={codeBusy}>{t('si.confirm')}</Button>
            <button type="button" className="nexus-card__toggle" onClick={() => void handleResend()} disabled={codeBusy || resendIn > 0}>
              {resendIn > 0 ? t('si.resendIn', { secs: resendIn }) : t('si.resend')}
            </button>
          </div>
          <button type="button" className="nexus-card__toggle" onClick={leaveCode}>{t('si.back')}</button>
        </form>
      ) : (
        <form onSubmit={handleSubmit} className="nexus-card__form">
          {nexusAvailable && (
            <>
              <Button
                type="button"
                variant="primary"
                size="md"
                fullWidth
                onClick={handleNexus}
                disabled={loading || signOutPending}
                className="nexus-card__nexus"
              >
                <span className="nexus-card__nexus-glyph" aria-hidden="true">◈</span>
                {t('auth.nexus')}
              </Button>
              {nexusStale ? (
                <>
                  <p className="nexus-card__nexus-note" role="status">{t('auth.nexusStale')}</p>
                  <Button type="button" variant="secondary" size="sm" fullWidth onClick={() => void openNexus()}>
                    {t('auth.nexusOpen')}
                  </Button>
                </>
              ) : (
                <p className="nexus-card__nexus-note">
                  {t('auth.nexusNote')}
                </p>
              )}
            </>
          )}

          <Button
            type="button"
            variant="secondary"
            size="md"
            fullWidth
            onClick={handleGoogle}
            disabled={loading || signOutPending}
            className="nexus-card__google"
          >
            {t('auth.google')}
          </Button>

          <div className="nexus-card__divider">
            <span>{t('sync.orUseEmail')}</span>
          </div>

          <label className="settings-field">
            <span className="settings-field__sublabel">{t('auth.emailLabel')}</span>
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </label>
          <label className="settings-field settings-field--mt">
            <span className="settings-field__sublabel">{t('auth.passwordLabel')}</span>
            <input
              type="password"
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={mode === 'signup' ? PASSWORD_MIN_LENGTH : undefined}
              aria-describedby={mode === 'signup' ? 'nexus-pw-rules' : undefined}
            />
          </label>
          {mode === 'signup' && (
            <PasswordChecklist id="nexus-pw-rules" password={password} flagMissing={pwFlag} />
          )}
          {/* The age limit and privacy link, wherever an account can start. */}
          {mode === 'signup' && <div className="nexus-card__meta"><AgeNote /></div>}

          {(localError ?? lastError) && (
            <p className="nexus-card__error">{localError ?? lastError}</p>
          )}

          <div className="nexus-card__actions">
            <Button type="submit" variant="primary" size="sm" disabled={loading || signOutPending}>
              {loading ? '…' : mode === 'signin' ? t('auth.signIn') : t('auth.createAccount')}
            </Button>
            <button
              type="button"
              className="nexus-card__toggle"
              onClick={() => {
                setMode(mode === 'signin' ? 'signup' : 'signin');
                setLocalError(null);
              }}
            >
              {mode === 'signin' ? t('auth.needAccount') : t('auth.haveAccount')}
            </button>
          </div>

          {pendingCount > 0 && (
            <p className="nexus-card__meta">
              {t('sync.queuedSignedOut', { count: pendingCount })}
            </p>
          )}
        </form>
      )}
    </Card>
  );
}
