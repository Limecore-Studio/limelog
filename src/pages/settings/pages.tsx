// limelog#250: the Settings subpages, one per group of the list. Each was a
// group of the one long Settings page (limelog#230); the controls, their
// stores and their storage keys are the same, only regrouped. Loaded on
// demand, the first time a group opens.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Check } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { Sheet } from '@/components/kit/Sheet';
import { Stepper, TextField } from '@/components/kit/Form';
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
import { version as appVersion } from '../../../package.json';
import '@/i18n/consentStrings'; // consent.* (loaded on demand)
import { Group, InfoSwitch, NavRow } from './parts';

const openLink = (href: string) => window.open(href, '_blank', 'noopener,noreferrer');

export function AccountPage() {
  const { t } = useTranslation();
  const { profile, setName } = useUserStore();
  const [nameVal, setNameVal] = useState(profile.name);
  // Back and Esc leave the page without blurring the field: keep the name
  // typed so far, as leaving the field would.
  const latest = useRef(nameVal);
  useEffect(() => {
    latest.current = nameVal;
  });
  useEffect(
    () => () => {
      const name = latest.current.trim();
      if (name && name !== useUserStore.getState().profile.name) setName(name);
    },
    [setName],
  );
  return (
    <Group>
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
  );
}

export function TrainingPage({ onInjuries }: { onInjuries: () => void }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { profile, setUnit, updateDeloadThresholds } = useUserStore();
  const exercises = useProgramStore((s) => s.exercises);
  const exerciseCount = exercises.filter((e) => !e.archived).length;
  const [units, setUnits] = useState(false);
  const activeInjuries = profile.activeRestrictions.filter((r) => r.active).length;
  const unitLabel = t(profile.unitPreference === 'lb' ? 'profile.unitsImperial' : 'profile.unitsMetric');
  const d = profile.deloadThresholds;
  return (
    <>
      <Group>
        <NavRow label={t('profile.units')} value={unitLabel} onClick={() => setUnits(true)} />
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
      </Group>
      <Group label={t('settings.bodyAndExercises')}>
        <NavRow label={t('settings.injuryRestrictions')} value={t('settings.activeCount', { count: activeInjuries })} onClick={onInjuries} />
        <NavRow label={t('settings.myExercises')} value={t('settings.inLibrary', { count: exerciseCount })} onClick={() => navigate('/library')} />
      </Group>

      <Sheet open={units} title={t('profile.units')} onClose={() => setUnits(false)}>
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
                setUnits(false);
              }}
            >
              <span className="kit-option__label">{t(u === 'kg' ? 'profile.unitsMetric' : 'profile.unitsImperial')}</span>
              {profile.unitPreference === u && <Check size={18} aria-hidden="true" />}
            </button>
          ))}
        </div>
      </Sheet>
    </>
  );
}

export function AppearancePage() {
  return (
    <Group>
      <ThemeCard />
    </Group>
  );
}

/** limelog#355 (LL-9): opened from its own row in the Settings list. */
export function LanguageSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const currentLang = (i18n.language || 'en').split('-')[0] as Lang;
  return (
    <Sheet open={open} title={t('settings.language')} variant="full" onClose={onClose}>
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
              onClose();
            }}
          >
            <span className="kit-option__label">{LANGUAGE_NAMES[code]}</span>
            {currentLang === code && <Check size={18} aria-hidden="true" />}
          </button>
        ))}
      </div>
    </Sheet>
  );
}

export function PrivacyPage() {
  const { t } = useTranslation();
  const signedIn = useNexusStore((s) => !!s.userId);
  const errorReports = useErrorReportsEnabled();
  const appOpens = useSyncExternalStore(subscribeConsent, () => hasConsent('appOpens'));
  return (
    <Group>
      <div className="set-pad">
        <AiKeySettings />
        <HealthConsentField />
        <InfoSwitch label={t('settings.errorReports')} info={t('settings.errorReportsNote')} checked={errorReports} onChange={setErrorReportsEnabled} />
        {signedIn && (
          <InfoSwitch label={t('consent.appOpens')} info={t('consent.appOpensNote')} checked={appOpens} onChange={(v) => setConsent({ appOpens: v })} />
        )}
      </div>
      <NavRow label={t('settings.privacyPolicy')} onClick={() => openLink('https://limecore.dev/privacy')} external />
    </Group>
  );
}

export interface DataPageProps {
  onExport: () => void;
  /** `showPage`: an account holder is shown the delete page instead of the
   *  question; a guest is asked at once. */
  onDeleteAccount: (showPage?: () => void) => void;
  deleting: boolean;
  dataMsg: string | null;
}

export function DataPage({ onExport, onDeleteAccount, deleting, dataMsg, onDeletePage }: DataPageProps & { onDeletePage: () => void }) {
  const { t } = useTranslation();
  return (
    <Group>
      <NavRow label={t('settings.exportData')} onClick={onExport} />
      <NavRow label={deleting ? t('settings.deletingAccount') : t('settings.deleteAccount')} onClick={() => onDeleteAccount(onDeletePage)} danger />
      {dataMsg && <p className="set-msg" role="status">{dataMsg}</p>}
    </Group>
  );
}

/** limelog#355 (LL-14): what goes, the export, then the delete. */
export function DeleteAccountPage({ onExport, onDeleteAccount, deleting, dataMsg }: DataPageProps) {
  const { t } = useTranslation();
  return (
    <div className="set-delete">
      <p className="set-info">{t('setx.deletePageBody')}</p>
      <button type="button" className="kit-btn kit-btn--outline" onClick={onExport}>{t('setx.exportFirst')}</button>
      <button type="button" className="kit-btn kit-btn--danger" disabled={deleting} onClick={() => onDeleteAccount()}>
        {deleting ? t('settings.deletingAccount') : t('settings.deleteAccount')}
      </button>
      {dataMsg && <p className="set-msg" role="status">{dataMsg}</p>}
    </div>
  );
}

export function SupportPage() {
  const { t } = useTranslation();
  const [feedback, setFeedback] = useState(false);
  return (
    <>
      <Group>
        <NavRow label={t('profile.feedback')} onClick={() => setFeedback(true)} />
        <NavRow label={t('settings.supportDev')} value={t('settings.kofi')} onClick={() => openLink('https://ko-fi.com/limecorestudio')} external />
        <NavRow label={t('settings.discord')} onClick={() => openLink('https://discord.gg/g8VuB4yXHY')} external />
      </Group>
      <Sheet open={feedback} title={t('profile.feedback')} variant="full" onClose={() => setFeedback(false)}>
        <FeedbackCard />
      </Sheet>
    </>
  );
}

export function AboutPage() {
  const { t } = useTranslation();
  const { enabled: fdroid } = useFdroidUpdate();
  return (
    <Group>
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
  );
}
