// Theme picker. v1.13 Item 5; since v2 (LimeLog#258) every theme is free, so
// there is no locked state, lock icon or supporter note.

import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Card } from '@/components/ui';
import { useThemeStore, THEME_IDS, type ThemeId } from '@/store/themeStore';
import './ThemeCard.css';

export function ThemeCard() {
  const { t } = useTranslation();
  const theme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);

  return (
    <Card padding="md">
      <span className="settings-field__label">{t('settings.theme')}</span>
      <div className="theme-grid">
        {THEME_IDS.map((id: ThemeId) => {
          const active = theme === id;
          return (
            <button
              key={id}
              type="button"
              className={`theme-swatch${active ? ' theme-swatch--active' : ''}`}
              onClick={() => setTheme(id)}
              aria-pressed={active}
            >
              {/* Real tokens, not a picture of them: each preview is painted
                  by the same CSS the theme ships, so a swatch cannot drift
                  from the thing it is advertising. */}
              <span className={`theme-swatch__preview theme-swatch__preview--${id}`} aria-hidden="true">
                <span className="theme-swatch__preview-bar" />
                <span className="theme-swatch__preview-accent" />
              </span>
              <span className="theme-swatch__name">
                {active && <Check size={16} aria-hidden="true" />}
                {t(`settings.themeName.${id}`)}
              </span>
            </button>
          );
        })}
      </div>
    </Card>
  );
}
