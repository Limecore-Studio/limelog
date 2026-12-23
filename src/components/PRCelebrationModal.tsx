// ─── v1.6 PR Celebration ─────────────────────────────────────────────────
//
// Fires the moment a finalized session sets one or more new Personal Records.
// Mounted once at the app root (outside the route tree) so it survives the
// post-finish navigate('/today'). Reads the just-detected PRs off logStore;
// dismissing clears them.

import { useLogStore } from '@/store/logStore';
import { useTranslation } from 'react-i18next';
import { useUserStore } from '@/store/userStore';
import { formatWeight } from '@/utils/helpers';
import { Trophy } from 'lucide-react';
import { Sheet } from '@/components/kit/Sheet';
import './PRCelebrationModal.css';
import { exerciseLabel } from '@/i18n/names';
import { ltr } from '@/utils/bidi';

export function PRCelebrationModal() {
  const prs = useLogStore((s) => s.lastCelebratedPRs);
  const clear = useLogStore((s) => s.clearCelebratedPRs);
  const { t } = useTranslation();
  const unit = useUserStore((s) => s.profile.unitPreference);

  if (!prs || prs.length === 0) return null;

  return (
    <Sheet
      open
      variant="dialog"
      title={t('progress.newPrTitle', { count: prs.length })}
      onClose={clear}
      actions={
        <button type="button" className="kit-btn kit-btn--primary" data-autofocus onClick={clear}>{t('progress.nice')}</button>
      }
    >
      <div className="pr-modal">
        <div className="pr-modal__burst" aria-hidden="true">
          <Trophy size={34} />
        </div>
      <div className="pr-modal__list">
        {prs.map((pr) => (
          <div key={pr.id} className="pr-modal__row">
            <span className="pr-modal__ex">{exerciseLabel(pr.exerciseName)}</span>
            <span className="pr-modal__val">
              {pr.weightKg > 0 ? ltr(`${formatWeight(pr.weightKg, unit)} × ${pr.reps}`) : t('progress.repsOnly', { count: pr.reps })}
            </span>
          </div>
        ))}
      </div>
      </div>
    </Sheet>
  );
}
