import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useUserStore } from '@/store/userStore';
import { InjuryForm } from '@/components/InjuryForm';
import { ShieldAlert } from 'lucide-react';
import { useConfirm } from '@/components/confirmContext';
import { downloadExport, deleteAccount, wipeAllLocalData } from '@/lib/dataRights';
// v1.21.1 (limecore#102): auth.deleteNeedsSignIn / auth.deleteGuestErased live
// in the on-demand strings, not the startup en.json.
import '@/i18n/passwordStrings';
import { formatEraseDate } from '@/lib/pendingDeletion';
import { supabase, isNexusConfigured, readStoredSession } from '@/lib/supabase';
import { readOwner } from '@/lib/accountOwner';
import { useNexusStore } from '@/store/nexusStore';
import './ProfilePage.css';
import { PageHeader } from '@/components/kit/PageHeader';
import { SettingsView } from './SettingsView';
import { useSubpageBack } from './settings/useSubpageBack';
import { EmptyState, ListRow, SectionHeader } from '@/components/kit/Rows';
import { MoreMenu, RowActions } from '@/components/kit/Menu';
import type { InjuryRestriction } from '@/types/user';

/** limelog#250: Back and Esc on Injuries go to Settings → Training. */
function SubpageBack({ onBack }: { onBack: () => void }) {
  useSubpageBack(onBack);
  return null;
}

export function ProfilePage() {
  const { profile, resolveRestriction, removeRestriction } = useUserStore();
  const { t, i18n } = useTranslation();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();
  const view = params.get('view');
  const navigate = useNavigate();
  const location = useLocation();
  // Opened from Training: a history step back. Opened cold: Training.
  const injuriesBack = () => {
    if ((location.state as { fromList?: boolean } | null)?.fromList) navigate(-1);
    else setParams({ view: 'training' }, { replace: true });
  };
  const [editing, setEditing] = useState<InjuryRestriction | 'new' | null>(null);
  const askDelete = async (id: string, name: string) => {
    if (await confirm({ title: t('injury.deleteTitle'), message: t('injury.deleteBody', { name }), confirmLabel: t('injury.deleteRestriction') })) removeRestriction(id);
  };
  const [deleting, setDeleting] = useState(false);
  const [dataMsg, setDataMsg] = useState<string | null>(null);

  // ── GDPR Art. 20 — portability ──────────────────────────────────────────
  // Works as a guest too: a guest's training history never left the device,
  // but it is still their data.
  const onExport = async () => {
    setDataMsg(null);
    try {
      let account: { id: string; email?: string } | null = null;
      if (isNexusConfigured) {
        const { data } = await supabase.auth.getUser();
        if (data.user) account = { id: data.user.id, email: data.user.email };
      }
      // v1.21.1 (limecore#103): "Saved" only once the file is written; a
      // cancelled picker (null) says nothing.
      const name = await downloadExport(account);
      if (name) setDataMsg(t('settings.exportDone', { name }));
    } catch (e) {
      setDataMsg(t('settings.exportFailed', { msg: (e as Error).message }));
    }
  };

  // ── GDPR Art. 17 — erasure ──────────────────────────────────────────────
  // Two confirmations, because the erasure cannot be undone once it runs and
  // one account spans all three apps — which the second confirmation says.
  // v1.23 (limecore#136): an account is erased after 7 days, not at once;
  // signing in within them offers Cancel (PendingDeletionBanner).
  const onDeleteAccount = async () => {
    if (deleting) return;
    // A guest has no account: the device is erased at once, so none of the
    // account's wording (7 days to cancel) is true for them.
    const guest = !isNexusConfigured
      || (!useNexusStore.getState().userId && !readOwner() && !(await readStoredSession()));
    if (guest) {
      if (!(await confirm({ title: t('guestData.removeTitle'), message: t('guestData.removeBody'), confirmLabel: t('common.delete') }))) return;
    } else {
      // v1.24 polish (limelog#230): a question title and a verb naming the object.
      const verb = { title: t('settings.deleteTitle'), confirmLabel: t('settings.deleteVerb') };
      if (!(await confirm({ ...verb, message: t('settings.deleteAccountConfirm1') }))) return;
      if (!(await confirm({ ...verb, message: t('settings.deleteAccountConfirm2') }))) return;
    }
    setDataMsg(null);
    setDeleting(true);
    try {
      const { deleted, eraseAfter } = await deleteAccount({
        clearLocal: async () => {
          wipeAllLocalData();
        },
      });
      // v1.21.1 (limecore#102): say what actually happened.
      if (deleted === 'none') {
        // An account, but no usable session: nothing was touched.
        setDataMsg(t('auth.deleteNeedsSignIn'));
        setDeleting(false);
        return;
      }
      if (deleted === 'scheduled') {
        // limecore#136: the server holds the deletion for 7 days. The device
        // is already cleared and signed out, as for an immediate delete.
        const date = formatEraseDate(eraseAfter, i18n.language);
        await confirm({
          message: date ? t('auth.deleteScheduled', { date }) : t('auth.deleteScheduledSoon'),
          confirmLabel: t('common.continue'),
          destructive: false,
          notice: true,
        });
      }
      if (deleted === 'local') {
        // A guest: the device was erased, and there was no account.
        await confirm({
          message: t('auth.deleteGuestErased'),
          confirmLabel: t('common.continue'),
          cancelLabel: t('common.close'),
          destructive: false,
        });
      }
      window.location.reload();
    } catch (e) {
      setDataMsg(t('settings.deleteAccountFailed', { msg: (e as Error).message }));
      setDeleting(false);
    }
  };

  const activeRestrictions = profile.activeRestrictions.filter((r) => r.active);
  const resolvedRestrictions = profile.activeRestrictions.filter((r) => !r.active);

  // v1.24 polish (limelog#230): this route is Settings now, reached from the
  // avatar. Injuries opens from Settings → Training as a subview (?view=), so
  // no new route lands in the startup chunk.
  // C8: Library is the only exercise list. The old My exercises subview is
  // gone; a saved or restored ?view=exercises lands on Library instead.
  if (view === 'exercises') return <Navigate to="/library" replace />;
  if (view === 'injuries') {
    return (
      <>
        <SubpageBack onBack={injuriesBack} />
        <PageHeader
          title={t('settings.injuryRestrictions')}
          back={{ label: t('common.back'), onClick: injuriesBack }}
          end={null}
        />
        <div className="profile-page">
          <div className="profile-section">
            <SectionHeader label={t('profile.activeRestrictions')} addLabel={t('common.add')} onAdd={() => setEditing('new')} />
            <p className="profile-note">{t('profile.injuriesNote')}</p>
            {activeRestrictions.length === 0 ? (
              <EmptyState icon={<ShieldAlert />} text={t('profile.noRestrictions')} actionLabel={t('profile.addRestriction')} onAction={() => setEditing('new')} />
            ) : (
              <div className="profile-rows">
                {activeRestrictions.map((r) => (
                  <ListRow
                    key={r.id}
                    title={r.label}
                    tag={t(`profile.severity.${r.severity}`)}
                    meta={r.restrictedPatterns.length > 0 ? r.restrictedPatterns.map((p) => t(`library.pattern.${p}`, { defaultValue: p })).join(' · ') : undefined}
                    onClick={() => setEditing(r)}
                    actions={
                      <MoreMenu
                        label={t('profile.restrictionActions', { name: r.label })}
                        items={[
                          { label: t('profile.resolve'), onSelect: () => resolveRestriction(r.id) },
                          { label: t('injury.deleteRestrictionDots'), danger: true, onSelect: () => void askDelete(r.id, r.label) },
                        ]}
                      />
                    }
                  />
                ))}
              </div>
            )}
            {resolvedRestrictions.length > 0 && (
              <>
                <SectionHeader label={t('profile.resolved')} />
                <div className="profile-rows profile-rows--resolved">
                  {resolvedRestrictions.map((r) => (
                    <ListRow
                      key={r.id}
                      title={r.label}
                      actions={<RowActions label={t('profile.restrictionActions', { name: r.label })} onDelete={() => void askDelete(r.id, r.label)} deleteLabel={t('injury.deleteRestrictionDots')} />}
                    />
                  ))}
                </div>
              </>
            )}
            {editing && <InjuryForm editing={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
          </div>
        </div>
      </>
    );
  }

  return <SettingsView onExport={onExport} onDeleteAccount={onDeleteAccount} deleting={deleting} dataMsg={dataMsg} />;
}
