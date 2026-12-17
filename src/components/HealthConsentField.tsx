import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { useConfirm } from '@/components/confirmContext';
import { readHealthConsent, subscribeHealthConsent } from '@/lib/healthConsent';
import { grantHealthConsent, withdrawHealthConsent } from '@/lib/healthConsentActions';
import '@/i18n/healthStrings';
import { Switch } from '@/components/kit/Form';

// v1.22 (limecore#91) — the health-data consent in Settings: given (with its
// date) or not, and the way to change it. Withdrawing is confirmed, as it
// erases the server's copy.
export function HealthConsentField() {
  const { t, i18n } = useTranslation();
  const confirm = useConfirm();
  const rec = useSyncExternalStore(subscribeHealthConsent, () => JSON.stringify(readHealthConsent()));
  const r = JSON.parse(rec) as { granted: boolean; at: string } | null;
  const on = !!r?.granted;
  const date = r ? new Date(r.at).toLocaleDateString(i18n.language) : '';

  const choose = async (yes: boolean) => {
    if (yes === on) return;
    if (yes) return grantHealthConsent();
    if (await confirm({ message: t('healthConsent.withdrawConfirm'), confirmLabel: t('healthConsent.withdraw') })) withdrawHealthConsent();
  };

  // v1.24 polish (limelog#230): a switch; the status line is its helper.
  // "Declined" and "not asked yet" still read differently (v1.22 device pass).
  return (
    <Switch
      label={t('healthConsent.setting')}
      helper={on ? t('healthConsent.settingOn', { date }) : r ? t('healthConsent.settingDeclined', { date }) : t('healthConsent.settingUnasked')}
      checked={on}
      onChange={(v) => void choose(v)}
    />
  );
}
