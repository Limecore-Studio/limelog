// limelog#250: Settings, reached from the avatar, is a short list of groups
// (NCC#434's pattern, in LimeLog's kit): each row names the group, says its
// current value in one line, and opens the group as its own subpage at
// /profile?view=<group>. It replaces the one long page of limelog#230; the
// controls are the same ones, regrouped (settings/pages.tsx). Android Back
// and Esc go from a subpage to the list (useSubpageBack).
import { lazy, Suspense, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronRight, Database, Dumbbell, Globe, Info, LifeBuoy, Palette, ShieldCheck, User } from 'lucide-react';
import { PageHeader } from '@/components/kit/PageHeader';
import { useUserStore } from '@/store/userStore';
import { useNexusStore } from '@/store/nexusStore';
import { useThemeStore } from '@/store/themeStore';
import { LANGUAGE_NAMES, type Lang } from '@/i18n';
import { version as appVersion } from '../../package.json';
import '@/i18n/settingsStrings'; // setx.* (loaded with Settings)
import { Group } from './settings/parts';
import { useSubpageBack } from './settings/useSubpageBack';
import type { DataPageProps } from './settings/pages';
import './SettingsView.css';

const load = () => import('./settings/pages');
const AccountPage = lazy(() => load().then((m) => ({ default: m.AccountPage })));
const TrainingPage = lazy(() => load().then((m) => ({ default: m.TrainingPage })));
const AppearancePage = lazy(() => load().then((m) => ({ default: m.AppearancePage })));
const PrivacyPage = lazy(() => load().then((m) => ({ default: m.PrivacyPage })));
const DataPage = lazy(() => load().then((m) => ({ default: m.DataPage })));
const DeleteAccountPage = lazy(() => load().then((m) => ({ default: m.DeleteAccountPage })));
const SupportPage = lazy(() => load().then((m) => ({ default: m.SupportPage })));
const AboutPage = lazy(() => load().then((m) => ({ default: m.AboutPage })));
const LanguageSheet = lazy(() => load().then((m) => ({ default: m.LanguageSheet })));

const SETTINGS_PAGES = ['account', 'training', 'appearance', 'privacy', 'data', 'delete', 'support', 'about'] as const;
type SettingsPageId = (typeof SETTINGS_PAGES)[number];
const isPage = (v: string | null): v is SettingsPageId => !!v && (SETTINGS_PAGES as readonly string[]).includes(v);

/** A top-level row: icon, group name, its current value under it, chevron. */
function GroupRow({ icon, title, summary, onClick }: { icon: ReactNode; title: string; summary: string; onClick: () => void }) {
  return (
    <button type="button" className="set-row set-row--group" onClick={onClick}>
      <span className="set-row__icon" aria-hidden="true">{icon}</span>
      <span className="set-row__text">
        <span className="set-row__label">{title}</span>
        <span className="set-row__summary">{summary}</span>
      </span>
      <ChevronRight size={20} aria-hidden="true" className="set-row__chev" />
    </button>
  );
}

function Subpage({ title, onBack, children }: { title: string; onBack: () => void; children: ReactNode }) {
  const { t } = useTranslation();
  useSubpageBack(onBack);
  return (
    <>
      <PageHeader title={title} back={{ label: t('common.back'), onClick: onBack }} end={null} />
      <div className="set-page">
        <Suspense fallback={null}>{children}</Suspense>
      </div>
    </>
  );
}

export function SettingsView(data: DataPageProps) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const view = params.get('view');
  const page = isPage(view) ? view : null;

  const profile = useUserStore((s) => s.profile);
  const userEmail = useNexusStore((s) => (s.userId ? s.userEmail : null));
  const theme = useThemeStore((s) => s.theme);
  // Once opened it stays mounted, so the sheet closes the way the others do.
  const [language, setLanguage] = useState<'unused' | 'open' | 'closed'>('unused');
  const currentLang = (i18n.language || 'en').split('-')[0] as Lang;

  const open = (p: SettingsPageId | 'injuries') => setParams({ view: p }, { state: { fromList: true } });
  // Opened from the list: back is a history step, so the list is not stacked
  // twice. Opened cold (a restored or linked ?view=): replace with the list.
  const back = () => {
    if ((location.state as { fromList?: boolean } | null)?.fromList) navigate(-1);
    else setParams({}, { replace: true });
  };

  const titles: Record<SettingsPageId, string> = {
    account: t('settings.groupAccount'),
    training: t('settings.groupTraining'),
    appearance: t('settings.theme'),
    privacy: t('settings.privacy'),
    data: t('settings.yourData'),
    delete: t('settings.deleteAccount'),
    support: t('settings.groupSupport'),
    about: t('settings.about'),
  };

  if (page) {
    const body: Record<SettingsPageId, ReactNode> = {
      account: <AccountPage />,
      training: <TrainingPage onInjuries={() => open('injuries')} />,
      appearance: <AppearancePage />,
      privacy: <PrivacyPage />,
      data: <DataPage {...data} onDeletePage={() => open('delete')} />,
      delete: <DeleteAccountPage {...data} />,
      support: <SupportPage />,
      about: <AboutPage />,
    };
    return (
      <Subpage key={page} title={titles[page]} onBack={back}>
        {body[page]}
      </Subpage>
    );
  }

  const unitLabel = t(profile.unitPreference === 'lb' ? 'profile.unitsImperial' : 'profile.unitsMetric');
  // limelog#355 (LL-9): the suite's groups and order. No Notifications row:
  // LimeLog has no notification settings. Language has a row of its own, with
  // the language's own name, so it can be found in any language.
  const row = (id: SettingsPageId, icon: ReactNode, summary: string) => (
    <GroupRow key={id} icon={icon} title={titles[id]} summary={summary} onClick={() => open(id)} />
  );

  return (
    <>
      <PageHeader title={t('settings.title')} back={{ label: t('common.back'), onClick: () => navigate(-1) }} end={null} />
      <div className="set-page">
        <Group label={t('setx.groupYou')}>
          {row('account', <User size={20} />, userEmail ?? t('setx.guest'))}
          {row('appearance', <Palette size={20} />, t(`settings.themeName.${theme}`))}
          <GroupRow icon={<Globe size={20} />} title={t('settings.language')} summary={LANGUAGE_NAMES[currentLang]} onClick={() => setLanguage('open')} />
        </Group>
        <Group label={t('settings.groupTraining')}>
          {row('training', <Dumbbell size={20} />, unitLabel)}
        </Group>
        <Group label={t('setx.groupData')}>
          {row('privacy', <ShieldCheck size={20} />, t(profile.aiEnabled ? 'setx.aiOn' : 'setx.aiOff'))}
          {row('data', <Database size={20} />, t('setx.dataSummary'))}
        </Group>
        <Group label={t('setx.groupMore')}>
          {row('support', <LifeBuoy size={20} />, t('setx.supportSummary'))}
          {row('about', <Info size={20} />, `v${appVersion}`)}
        </Group>
      </div>
      {language !== 'unused' && (
        <Suspense fallback={null}>
          <LanguageSheet open={language === 'open'} onClose={() => setLanguage('closed')} />
        </Suspense>
      )}
    </>
  );
}
