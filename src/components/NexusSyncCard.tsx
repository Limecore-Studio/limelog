import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNexusStore } from '@/store/nexusStore';
import { Button, Card, Badge } from '@/components/ui';
import { Cloud, CloudOff } from 'lucide-react';
import { ChangeEmail } from '@/components/ChangeEmail';
import { useConfirm } from '@/components/confirmContext';
import { useLogStore } from '@/store/logStore';
import { listPhotos } from '@/lib/progressPhotos';
import { formatTime } from '@/utils/helpers';
import './NexusSyncCard.css';
import { useUserStore } from '@/store/userStore';
import { Switch } from '@/components/kit/Form';
import { useNavigate } from 'react-router-dom';

// limelog#352: signing in and creating an account happen on the sign-in screens
// (/signin), which also have "Forgot password".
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
    signOut,
    signOutPending,
    setSyncEnabled,
    retryPending,
  } = useNexusStore();

  // v1.18.1 (LimeLog#94) — signed in means a session (the account id), as
  // in App.tsx's gate: a sign-up waiting for its code sets the email alone.
  const signedInAs = userId ? userEmail : null;
  // v1.24 polish (limelog#230): the account card leads with the display name,
  // else the email — never the "Athlete" placeholder.
  const profileName = useUserStore((s) => s.profile.name);
  const userName = useNexusStore((s) => s.userName);
  const shownName = (profileName && profileName !== 'Athlete' ? profileName : userName) || signedInAs;
  const [retryStatus, setRetryStatus] = useState<string | null>(null);
  const confirm = useConfirm();
  const navigate = useNavigate();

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
      ) : (
        <div className="nexus-card__form">
          <p className="nexus-card__hint">{t('setx.signedOutLine')}</p>
          {lastError && <p className="nexus-card__error">{lastError}</p>}
          <Button variant="primary" size="md" fullWidth onClick={() => navigate('/signin')} disabled={loading || signOutPending}>
            {t('setx.signInOrCreate')}
          </Button>
          {pendingCount > 0 && (
            <p className="nexus-card__meta">
              {t('sync.queuedSignedOut', { count: pendingCount })}
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
