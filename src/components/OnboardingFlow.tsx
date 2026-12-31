// v1.7 — first-run onboarding wizard for LimeLog.
//
// Shows once on a fresh install, after the auth gate, when no sessions have
// been logged yet. Three steps: language → welcome → how to start (limelog#402:
// the three choices of Today's empty state, so setup ends in a workout or a
// program). Skippable at every step; Today then offers the same choices.
//
// Matches the FirstLaunchAuth industrial-brutalist lime language (Barlow
// Condensed wordmark, lime accent, dark base) so the two first-surfaces feel
// continuous.

import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui';
import { Dumbbell, ListChecks, Globe } from 'lucide-react';
import { setLanguage, SUPPORTED_LANGS, LANGUAGE_NAMES, type Lang } from '@/i18n';
import { useScrollSelectedIntoView } from '@/utils/useScrollSelectedIntoView';
import { setOnboarded } from '@/lib/onboarding';
import { useProgramStore } from '@/store/programStore';
import './OnboardingFlow.css';

interface Props {
  /** Fired when the user finishes or skips. Parent flips the gate and renders
   *  the main app. */
  onDone: () => void;
}

export function OnboardingFlow({ onDone }: Props) {
  const { t, i18n } = useTranslation();
  const currentLang = (i18n.language || 'en').split('-')[0] as Lang;
  const scrollRef = useScrollSelectedIntoView<HTMLDivElement>();
  const [step, setStep] = useState(0);
  // limelog#402 — set by the first tap on a choice. A ref, because the second
  // tap of a double tap arrives before a re-render could disable the button.
  const picked = useRef(false);
  const [busy, setBusy] = useState(false);

  function finish() {
    setOnboarded();
    onDone();
  }

  // The router is not mounted yet: it reads the address when the app renders.
  // Today goes underneath, so Back from the chosen screen lands there.
  function openAt(route: string) {
    window.history.replaceState(null, '', '/today');
    if (route !== '/today') window.history.pushState(null, '', route);
    finish();
  }

  /** Run one choice. Each one calls what Today's empty state calls, then
   *  `openAt`. If it fails, the app opens on Today, which offers it again.
   *
   *  `openAt` must follow what creates a workout with no `await` in between:
   *  the app's gate drops setup as soon as one exists, and the router reads
   *  the address then. */
  async function pick(run: () => Promise<void>) {
    if (picked.current) return;
    picked.current = true;
    setBusy(true);
    try {
      await run();
    } catch (e) {
      console.error('[setup] could not start:', e);
      openAt('/today');
    }
  }

  const pickStarter = () =>
    pick(async () => {
      const { createStarterProgram } = await import('@/data/starterProgram');
      // Programs stay on the device over a sign-out, and Today only offers the
      // ready-made one when there is none: never make a second copy of it.
      const { programs, setActiveProgram } = useProgramStore.getState();
      const have = programs.find((p) => p.nameKey === 'today.starterProgramName');
      if (have) setActiveProgram(have.id);
      else await createStarterProgram(t);
      openAt('/today');
    });

  const pickEmpty = () =>
    pick(async () => {
      const { startEmptyWorkout } = await import('@/lib/emptyWorkout');
      openAt(`/workout/${startEmptyWorkout(t)}`);
    });

  const pickOwn = () => pick(async () => openAt('/program'));

  return (
    <div className="onb-wrap">
      {/* Keyed by step: each one starts at its top. */}
      <div className="onb-scroll" key={step} ref={scrollRef}>
      <div className="onb-stack">
        <div className="onb-header">
          <span className="onb-wordmark">{t('app.name')}</span>
          <span className="onb-tagline">{t('app.tagline')}</span>
        </div>

        {/* Brutalist step counter + hard lime progress slab */}
        <div className="onb-progress">
          <span className="onb-count">
            <b>{String(step + 1).padStart(2, '0')}</b>
            <span className="onb-count-total">/ 03</span>
          </span>
          <div className="onb-bars">
            {[0, 1, 2].map((i) => (
              <span key={i} className={`onb-bar${i <= step ? ' on' : ''}`} />
            ))}
          </div>
        </div>

        <div className="onb-card">
          {step === 0 && (
            <div className="onb-step">
              <div className="onb-icon"><Globe size={28} aria-hidden="true" /></div>
              <h1 className="onb-title">{t('onboarding.languageTitle')}</h1>
              <p className="onb-sub">{t('onboarding.languageBody')}</p>
              <div className="onb-langs">
                {SUPPORTED_LANGS.map((code) => (
                  <button
                    key={code}
                    className={`onb-goal${currentLang === code ? ' is-selected' : ''}`}
                    onClick={() => setLanguage(code)}
                    aria-pressed={currentLang === code}
                  >
                    {LANGUAGE_NAMES[code]}
                  </button>
                ))}
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="onb-step">
              <div className="onb-icon"><Dumbbell size={28} aria-hidden="true" /></div>
              <h1 className="onb-title">{t('onboarding.welcomeTitle')}</h1>
              <p className="onb-sub">{t('onboarding.welcomeBody')}</p>
            </div>
          )}

          {step === 2 && (
            <div className="onb-step">
              <div className="onb-icon"><ListChecks size={28} aria-hidden="true" /></div>
              <h1 className="onb-title">{t('onboarding.startTitle')}</h1>
              <p className="onb-sub">{t('today.starterBody')}</p>
              <div className="onb-choices">
                <Button variant="primary" size="lg" disabled={busy} onClick={pickStarter}>
                  {t('today.starterUse')}
                </Button>
                <Button variant="ghost" size="lg" disabled={busy} onClick={pickEmpty}>
                  {t('today.emptyWorkout')}
                </Button>
                <Button variant="ghost" size="lg" disabled={busy} onClick={pickOwn}>
                  {t('today.starterOwn')}
                </Button>
              </div>
            </div>
          )}
        </div>

      </div>
      </div>

      {/* limelog#355 (LL-5): always in view, however far the step scrolls. */}
      <div className="onb-actions">
        <button className="onb-skip" onClick={finish} disabled={busy}>
          {t('onboarding.skip')}
        </button>
        {step < 2 && (
          <Button variant="primary" size="lg" onClick={() => setStep(step + 1)}>
            {t(step === 1 ? 'onboarding.getStarted' : 'common.continue')}
          </Button>
        )}
      </div>
    </div>
  );
}
