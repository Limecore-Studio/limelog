// B1 page header: one bar instead of the avatar row above a large title.
// Order: back (subpages only) · title · date · one primary action · ⋯ ·
// avatar. Covers the status-bar inset. At 150 % text the title wraps before
// anything truncates; RTL mirrors the order (flex + logical properties).
import { lazy, Suspense } from 'react';
import { HeaderAvatar } from './HeaderAvatar';
import type { ActionSpec, MenuItem } from './types';
import './kit.css';

// Today is in the startup chunk and has no ⋯; the menu loads on demand so the
// header costs startup as little as possible (625 KiB budget).
const RowActions = lazy(() => import('./Menu').then((m) => ({ default: m.RowActions })));

interface PageHeaderProps {
  title: string;
  /** Short date beside the title (Intl weekday/day/month), optional. */
  date?: string;
  /** Subpages only: the control that goes back, with its tooltip. */
  back?: ActionSpec;
  /** The page's one primary action ("+ New", "+ Log"). */
  action?: ActionSpec;
  /** Everything else goes in ⋯. */
  menu?: MenuItem[];
  menuLabel?: string;
  /** Where the avatar leads: Settings. False hides it (subpages of Settings). */
  avatarTo?: string | false;
}

export function PageHeader({ title, date, back, action, menu, menuLabel, avatarTo = '/profile' }: PageHeaderProps) {
  return (
    <header className="kit-header">
      {back && (
        <button type="button" className="kit-icon-btn kit-header__back" aria-label={back.label} title={back.label} onClick={back.onClick}>
          <span className="kit-back-icon" aria-hidden="true" />
        </button>
      )}
      <div className="kit-header__titles">
        <h1 className="kit-header__title">{title}</h1>
        {date && <span className="kit-header__date">{date}</span>}
      </div>
      {action && (
        <button type="button" className="kit-header__action" onClick={action.onClick}>
          {action.icon}
          <span>{action.label}</span>
        </button>
      )}
      {menu && menu.length > 0 && (
        <Suspense fallback={<span className="kit-icon-btn" aria-hidden="true" />}>
          <RowActions label={menuLabel ?? title} items={menu} />
        </Suspense>
      )}
      {avatarTo !== false && <HeaderAvatar to={avatarTo} />}
    </header>
  );
}
