// v1.23 (limecore#136) — prove it is you, right before Delete my account.
//
// The delete-account function used to erase on nothing but the session's
// bearer token, so a stolen token was an instant, unrecoverable erasure. Now
// it erases at once only after a sign-in in the last ten minutes; any other
// request becomes a deletion that runs after 7 days, with a cancel link
// emailed to the account address.
//
// So this asks for the password (a fresh sign-in) and resolves 'now'. An
// account without a password (Google only) cannot be re-checked here
// (limelog#192), and anyone who cannot use their password can take the 7-day
// route instead: both resolve 'later'. Cancel resolves null and nothing runs.
//
// Built on ConfirmDialog's look (cfd-*): it is the same kind of moment.

import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { reauthMethod, reauthWithPassword } from '@/lib/dataRights';
import { translateAuthError } from '@/lib/authErrors';
import './ConfirmDialog.css';
import './DeleteReauth.css';

export type ReauthChoice = 'now' | 'later' | null;

export function DeleteReauth({ onDone }: { onDone: (choice: ReauthChoice) => void }) {
  const { t } = useTranslation();
  const [method, setMethod] = useState<'password' | 'none' | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    reauthMethod()
      .then((m) => { if (live) setMethod(m); })
      .catch(() => { if (live) setMethod('none'); });
    return () => { live = false; };
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError(null);
    try {
      await reauthWithPassword(password);
      setPassword('');
      onDone('now');
    } catch (err) {
      setError(translateAuthError(err as Error, t) ?? t('auth.deleteReauthFailed'));
      setBusy(false);
    }
  };

  const cancel = () => { if (!busy) onDone(null); };

  return (
    <div className="cfd-backdrop" role="dialog" aria-modal="true" onClick={cancel}>
      <div className="cfd-card" onClick={(e) => e.stopPropagation()}>
        <h2 className="cfd-title">{t('auth.deleteReauthTitle')}</h2>
        {method === 'password' && (
          <form onSubmit={submit}>
            <p className="cfd-message">{t('auth.deleteReauthPassword')}</p>
            <input
              className="dra-input"
              type="password"
              autoComplete="current-password"
              aria-label={t('auth.deleteReauthPasswordLabel')}
              placeholder={t('auth.deleteReauthPasswordLabel')}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={busy}
              autoFocus
            />
            {error && <p className="dra-error" role="alert">{error}</p>}
            <div className="cfd-actions">
              <button type="button" className="cfd-btn" onClick={cancel} disabled={busy}>
                {t('common.cancel')}
              </button>
              <button type="submit" className="cfd-btn cfd-btn--danger" disabled={busy || !password}>
                {t('auth.deleteReauthNow')}
              </button>
            </div>
            <button type="button" className="dra-later" onClick={() => onDone('later')} disabled={busy}>
              {t('auth.deleteReauthLater')}
            </button>
          </form>
        )}
        {method === 'none' && (
          <>
            <p className="cfd-message">{t('auth.deleteReauthNoPassword')}</p>
            <div className="cfd-actions">
              <button type="button" className="cfd-btn" onClick={cancel}>
                {t('common.cancel')}
              </button>
              <button type="button" className="cfd-btn cfd-btn--danger" onClick={() => onDone('later')}>
                {t('auth.deleteReauthSchedule')}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
