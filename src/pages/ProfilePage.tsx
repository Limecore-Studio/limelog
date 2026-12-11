import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { useUserStore } from '@/store/userStore';
import { Button, Card, Badge, EmptyState } from '@/components/ui';
import { InjuryForm } from '@/components/InjuryForm';
import { ExerciseLibrary } from '@/components/ExerciseLibrary';
import { ShieldAlert } from 'lucide-react';
import { useConfirm } from '@/components/confirmContext';
import { downloadExport, deleteAccount, wipeAllLocalData } from '@/lib/dataRights';
// v1.21.1 (limecore#102): auth.deleteNeedsSignIn / auth.deleteGuestErased live
// in the on-demand strings, not the startup en.json.
import '@/i18n/passwordStrings';
import { formatEraseDate } from '@/lib/pendingDeletion';
import { supabase, isNexusConfigured } from '@/lib/supabase';
import './ProfilePage.css';
import { PageHeader } from '@/components/kit/PageHeader';
import { SettingsView } from './SettingsView';

export function ProfilePage() {
  const { profile, resolveRestriction, removeRestriction } = useUserStore();
  const { t, i18n } = useTranslation();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();
  const view = params.get('view');
  const [showInjuryForm, setShowInjuryForm] = useState(false);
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
    // v1.24 polish (limelog#230): a question title and a verb naming the object.
    const verb = { title: t('settings.deleteTitle'), confirmLabel: t('settings.deleteVerb') };
    if (!(await confirm({ ...verb, message: t('settings.deleteAccountConfirm1') }))) return;
    if (!(await confirm({ ...verb, message: t('settings.deleteAccountConfirm2') }))) return;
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
  // avatar. Injuries and My exercises open from Settings → Training as
  // subviews (?view=), so no new route lands in the startup chunk.
  if (view === 'injuries' || view === 'exercises') {
    return (
      <>
        <PageHeader
          title={t(view === 'injuries' ? 'settings.injuryRestrictions' : 'settings.myExercises')}
          back={{ label: t('common.back'), onClick: () => setParams({}, { replace: false }) }}
          end={null}
        />
        <div className="profile-page">
          {view === 'injuries' ? (
        <div className="profile-section">
              <div className="profile-section__header">
                <span className="profile-section__label">{t('profile.activeRestrictions')}</span>
                <Button size="sm" variant="primary" onClick={() => setShowInjuryForm(true)}>
                  {t('common.add')}
                </Button>
              </div>
    
              {showInjuryForm && (
                <InjuryForm onClose={() => setShowInjuryForm(false)} />
              )}
    
              {activeRestrictions.length === 0 && !showInjuryForm && (
                <EmptyState
                  icon={<ShieldAlert size={32} />}
                  title={t('profile.noRestrictionsTitle')}
                  description={t('profile.noRestrictionsBody')}
                />
              )}
    
              {activeRestrictions.map((r) => (
                <Card key={r.id} padding="sm">
                  <div className="restriction-row">
                    <div className="restriction-row__left">
                      <span className="restriction-row__label">{r.label}</span>
                      <Badge
                        label={t(`profile.severity.${r.severity}`, { defaultValue: r.severity })}
                        variant={r.severity === 'avoid' ? 'danger' : r.severity === 'modify' ? 'warning' : 'info'}
                      />
                    </div>
                    <div className="restriction-row__actions">
                      <Button size="sm" variant="ghost" onClick={() => resolveRestriction(r.id)}>{t('profile.resolve')}</Button>
                      <Button size="sm" variant="danger" onClick={() => removeRestriction(r.id)}>{t('profile.remove')}</Button>
                    </div>
                  </div>
                  {r.restrictedPatterns.length > 0 && (
                    <p className="restriction-row__patterns">
                      {t('profile.patterns', { list: r.restrictedPatterns.map((p) => t(`library.pattern.${p}`, { defaultValue: p })).join(', ') })}
                    </p>
                  )}
                </Card>
              ))}
    
              {resolvedRestrictions.length > 0 && (
                <>
                  <p className="profile-section__sublabel">{t('profile.resolved')}</p>
                  {resolvedRestrictions.map((r) => (
                    <Card key={r.id} padding="sm" className="restriction-row--resolved">
                      <div className="restriction-row">
                        <span className="restriction-row__label">{r.label}</span>
                        <Button size="sm" variant="danger" onClick={() => removeRestriction(r.id)}>{t('profile.remove')}</Button>
                      </div>
                    </Card>
                  ))}
                </>
              )}
            </div>
    
          ) : (
            <ExerciseLibrary />
          )}
        </div>
      </>
    );
  }

  return <SettingsView onExport={onExport} onDeleteAccount={onDeleteAccount} deleting={deleting} dataMsg={dataMsg} />;
}
