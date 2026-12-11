// v1.24 polish (limelog#230): Settings, reached from the avatar. One page in
// groups, in the order the design fixes: Account · Training · Appearance ·
// Language · Privacy & data · Support & feedback · About. Switches replace
// the On/Off button pairs, steppers replace the deload number fields, and the
// long notes moved behind ⓘ so each row is one line.
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronRight, ExternalLink, Info, Trash2 } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { PageHeader } from '@/components/kit/PageHeader';
import { Sheet } from '@/components/kit/Sheet';
import { Stepper, Switch, TextField } from '@/components/kit/Form';
import { useUserStore } from '@/store/userStore';
import { useProgramStore } from '@/store/programStore';
import { useNexusStore } from '@/store/nexusStore';
import { setLanguage, SUPPORTED_LANGS, LANGUAGE_NAMES, type Lang } from '@/i18n';
import { setErrorReportsEnabled, useErrorReportsEnabled } from '@/lib/errorReports';
import { hasConsent, setConsent, subscribeConsent } from '@/lib/consent';
import { setUpdateCheckEnabled, useFdroidUpdate } from '@/lib/fdroidUpdate';
import { NexusSyncCard } from '@/components/NexusSyncCard';
import { FeedbackCard } from '@/components/FeedbackCard';
import { ThemeCard } from '@/components/ThemeCard';
import { AiKeySettings } from '@/components/AiKeySettings';
import { HealthConsentField } from '@/components/HealthConsentField';
import { version as appVersion } from '../../package.json';
import '@/i18n/consentStrings'; // consent.* (loaded on demand)
import './SettingsView.css';

/** A group: caps label, then its rows on one card. */
function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="set-group" aria-label={label}>
      <h2 className="set-group__label">{label}</h2>
      <div className="set-group__card">{children}</div>
    </section>
  );
}

/** A one-line row that opens something: label, current value, chevron. */
function NavRow({ label, value, onClick, danger, external }: { label: string; value?: string; onClick: () => void; danger?: boolean; external?: boolean }) {
  return (
    <button type="button" className={`set-row${danger ? ' set-row--danger' : ''}`} onClick={onClick}>
      {danger && <Trash2 size={18} aria-hidden="true" />}
      <span className="set-row__label">{label}</span>
      {value && <span className="set-row__value">{value}</span>}
      {external ? <ExternalLink size={18} aria-hidden="true" /> : !danger && <ChevronRight size={18} aria-hidden="true" className="set-row__chev" />}
    </button>
  );
}

/** A switch row with its details behind ⓘ. */
function InfoSwitch({ label, helper, info, checked, onChange, disabled }: { label: string; helper?: ReactNode; info: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <div className="set-switch">
      <Switch label={label} helper={helper} checked={checked} onChange={onChange} disabled={disabled} />
      <button type="button" className="kit-icon-btn" aria-label={t('settings.moreInfo', { label })} title={t('settings.moreInfo', { label })} onClick={() => setOpen(true)}>
        <Info size={20} aria-hidden="true" />
      </button>
      <Sheet open={open} title={label} onClose={() => setOpen(false)}>
        <div className="set-info">{info}</div>
      </Sheet>
    </div>
  );
}

const openLink = (href: string) => window.open(href, '_blank', 'noopener,noreferrer');

interface SettingsViewProps {
  onExport: () => void;
  onDeleteAccount: () => void;
  deleting: boolean;
  dataMsg: string | null;
}

export function SettingsView({ onExport, onDeleteAccount, deleting, dataMsg }: SettingsViewProps) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { profile, setName, setUnit, updateDeloadThresholds } = useUserStore();
  const exercises = useProgramStore((s) => s.exercises);
  const exerciseCount = exercises.filter((e) => !e.archived).length;
  const signedIn = useNexusStore((s) => !!s.userId);
  const errorReports = useErrorReportsEnabled();
  const appOpens = useSyncExternalStore(subscribeConsent, () => hasConsent('appOpens'));
  const { enabled: fdroid } = useFdroidUpdate();
  const currentLang = (i18n.language || 'en').split('-')[0] as Lang;
  const [nameVal, setNameVal] = useState(profile.name);
  const [sheet, setSheet] = useState<null | 'units' | 'language' | 'feedback'>(null);
  const activeInjuries = profile.activeRestrictions.filter((r) => r.active).length;
  const unitLabel = t(profile.unitPreference === 'lb' ? 'profile.unitsImperial' : 'profile.unitsMetric');
  const d = profile.deloadThresholds;

  return (
    <>
      <PageHeader title={t('settings.title')} back={{ label: t('common.back'), onClick: () => navigate(-1) }} end={null} />
      <div className="set-page">
        <Group label={t('settings.groupAccount')}>
          <NexusSyncCard />
          <div className="set-pad">
            <TextField
              label={t('settings.displayName')}
              value={nameVal}
              onChange={setNameVal}
              onBlur={() => nameVal.trim() && setName(nameVal.trim())}
              autoComplete="nickname"
            />
          </div>
        </Group>

        <Group label={t('settings.groupTraining')}>
          <NavRow label={t('profile.units')} value={unitLabel} onClick={() => setSheet('units')} />
          <div className="set-pad">
            <Stepper
              label={t('settings.stallCount')}
              helper={t('settings.stallCountHelp')}
              value={d.stallCountTrigger}
              min={1}
              max={10}
              onChange={(v) => updateDeloadThresholds({ stallCountTrigger: v })}
              atMin={t('kit.atMin', { n: 1 })}
              atMax={t('kit.atMax', { n: 10 })}
            />
            <Stepper
              label={t('settings.fatigueTrigger')}
              helper={t('settings.fatigueTriggerHelp')}
              value={d.avgFatigueTrigger}
              min={1}
              max={10}
              step={0.5}
              format={(v) => v.toLocaleString(i18n.language, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
              onChange={(v) => updateDeloadThresholds({ avgFatigueTrigger: v })}
              atMin={t('kit.atMin', { n: 1 })}
              atMax={t('kit.atMax', { n: 10 })}
            />
          </div>
          <h3 className="set-sub">{t('settings.bodyAndExercises')}</h3>
          <NavRow label={t('settings.injuryRestrictions')} value={t('settings.activeCount', { count: activeInjuries })} onClick={() => navigate('/profile?view=injuries')} />
          <NavRow label={t('settings.myExercises')} value={t('settings.inLibrary', { count: exerciseCount })} onClick={() => navigate('/profile?view=exercises')} />
        </Group>

        <Group label={t('settings.theme')}>
          <ThemeCard />
        </Group>

        <Group label={t('settings.language')}>
          <NavRow label={t('settings.language')} value={LANGUAGE_NAMES[currentLang]} onClick={() => setSheet('language')} />
        </Group>

        <Group label={t('settings.groupPrivacy')}>
          <div className="set-pad">
            <AiKeySettings />
            <HealthConsentField />
            <InfoSwitch label={t('settings.errorReports')} info={t('settings.errorReportsNote')} checked={errorReports} onChange={setErrorReportsEnabled} />
            {signedIn && (
              <InfoSwitch label={t('consent.appOpens')} info={t('consent.appOpensNote')} checked={appOpens} onChange={(v) => setConsent({ appOpens: v })} />
            )}
          </div>
          <NavRow label={t('settings.privacyPolicy')} onClick={() => openLink('https://limecore.dev/privacy')} external />
          <NavRow label={t('settings.exportData')} onClick={onExport} />
          <NavRow label={deleting ? t('settings.deletingAccount') : t('settings.deleteAccount')} onClick={onDeleteAccount} danger />
          {dataMsg && <p className="set-msg" role="status">{dataMsg}</p>}
        </Group>

        <Group label={t('settings.groupSupport')}>
          <NavRow label={t('profile.feedback')} onClick={() => setSheet('feedback')} />
          <NavRow label={t('settings.supportDev')} value={t('settings.kofi')} onClick={() => openLink('https://ko-fi.com/limecorestudio')} external />
          <NavRow label={t('settings.discord')} onClick={() => openLink('https://discord.gg/g8VuB4yXHY')} external />
        </Group>

        <Group label={t('settings.about')}>
          <div className="set-row set-row--static">
            {/* i18n-ignore: the product name */}
            <span className="set-row__label">LimeLog</span>
            <span className="set-row__value">v{appVersion}</span>
          </div>
          {Capacitor.getPlatform() === 'android' && (
            <div className="set-pad">
              <InfoSwitch label={t('settings.fdroidCheck')} info={t('settings.fdroidCheckNote')} checked={fdroid} onChange={setUpdateCheckEnabled} />
            </div>
          )}
        </Group>
      </div>

      <Sheet open={sheet === 'units'} title={t('profile.units')} onClose={() => setSheet(null)}>
        <p className="set-info">{t('profile.unitsHint')}</p>
        <div role="radiogroup" aria-label={t('profile.units')} className="kit-options">
          {(['kg', 'lb'] as const).map((u) => (
            <button
              key={u}
              type="button"
              role="radio"
              aria-checked={profile.unitPreference === u}
              className={`kit-option${profile.unitPreference === u ? ' kit-option--on' : ''}`}
              onClick={() => {
                setUnit(u);
                setSheet(null);
              }}
            >
              <span className="kit-option__label">{t(u === 'kg' ? 'profile.unitsMetric' : 'profile.unitsImperial')}</span>
              {profile.unitPreference === u && <Check size={18} aria-hidden="true" />}
            </button>
          ))}
        </div>
      </Sheet>

      <Sheet open={sheet === 'language'} title={t('settings.language')} variant="full" onClose={() => setSheet(null)}>
        <div role="radiogroup" aria-label={t('settings.language')} className="kit-options">
          {SUPPORTED_LANGS.map((code) => (
            <button
              key={code}
              type="button"
              role="radio"
              aria-checked={currentLang === code}
              data-autofocus={currentLang === code ? true : undefined}
              lang={code}
              className={`kit-option${currentLang === code ? ' kit-option--on' : ''}`}
              onClick={() => {
                void setLanguage(code);
                setSheet(null);
              }}
            >
              <span className="kit-option__label">{LANGUAGE_NAMES[code]}</span>
              {currentLang === code && <Check size={18} aria-hidden="true" />}
            </button>
          ))}
        </div>
      </Sheet>

      <Sheet open={sheet === 'feedback'} title={t('profile.feedback')} variant="full" onClose={() => setSheet(null)}>
        <FeedbackCard />
      </Sheet>
    </>
  );
}
