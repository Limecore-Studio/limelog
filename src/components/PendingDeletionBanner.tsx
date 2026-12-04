// v1.23 (limecore#136) — "Your account will be deleted on Y. Cancel deletion."
//
// Checked when an account signs in (userId changes) and on every resume, as
// in NCC and StudyDesk. The email that goes out with a deletion request has
// no link on purpose (nothing a mail scanner could trigger): this banner is
// where it is cancelled. See lib/pendingDeletion.ts for the rules.
//
// Loaded on demand (App.tsx, OptionalChunk) with its strings, which live in
// the on-demand passwordStrings.json: nothing here is in the startup chunk.

import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { App as CapacitorApp } from '@capacitor/app';
import { useNexusStore } from '@/store/nexusStore';
import { readPendingDeletion, cancelPendingDeletion, formatEraseDate } from '@/lib/pendingDeletion';
import '@/i18n/passwordStrings';
import './ReferralPrompt.css';
import './PendingDeletionBanner.css';

type State =
  | { kind: 'none' }
  | { kind: 'pending'; eraseAfter: string; busy?: boolean; failed?: boolean }
  | { kind: 'cancelled' };

export function PendingDeletionBanner() {
  const { t, i18n } = useTranslation();
  const userId = useNexusStore((s) => s.userId);
  const [state, setState] = useState<State>({ kind: 'none' });

  const check = useCallback(async (id: string | null, live: () => boolean) => {
    if (!id || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    const row = await readPendingDeletion(id);
    if (!live()) return;
    setState((s) => (row ? { kind: 'pending', eraseAfter: row.eraseAfter } : s.kind === 'cancelled' ? s : { kind: 'none' }));
  }, []);

  useEffect(() => {
    let alive = true;
    const live = () => alive && useNexusStore.getState().userId === userId;
    setState({ kind: 'none' });
    void check(userId, live);
    const onVisible = () => { if (document.visibilityState === 'visible') void check(userId, live); };
    document.addEventListener('visibilitychange', onVisible);
    const handle = CapacitorApp.addListener('resume', () => void check(userId, live));
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', onVisible);
      void handle.then((h) => h.remove()).catch(() => {});
    };
  }, [userId, check]);

  if (!userId || state.kind === 'none') return null;

  if (state.kind === 'cancelled') {
    return (
      <div className="ref-card pdl-card" role="status" aria-live="polite">
        <div className="ref-title">{t('auth.deletionCancelled')}</div>
        <button type="button" className="ref-option" onClick={() => setState({ kind: 'none' })}>
          {t('common.close')}
        </button>
      </div>
    );
  }

  const date = formatEraseDate(state.eraseAfter, i18n.language) ?? state.eraseAfter.slice(0, 10);
  const cancel = async () => {
    setState({ ...state, busy: true, failed: false });
    try {
      await cancelPendingDeletion(userId);
      setState({ kind: 'cancelled' });
    } catch {
      setState({ ...state, busy: false, failed: true });
    }
  };

  return (
    <div className="ref-card pdl-card" role="alert">
      <div className="ref-eyebrow">{t('auth.deletionPendingEyebrow')}</div>
      <div className="ref-title">{t('auth.deletionPending', { date })}</div>
      {state.failed && <div className="pdl-error">{t('auth.deletionCancelFailed')}</div>}
      <button type="button" className="ref-option pdl-cancel" onClick={cancel} disabled={state.busy}>
        {t('auth.deletionCancel')}
      </button>
    </div>
  );
}
