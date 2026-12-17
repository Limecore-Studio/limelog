// B1 page header: one bar instead of the avatar row above a large title.
// Order: back (subpages only) · title · date · one primary action · ⋯ · end
// (the avatar). Covers the status-bar inset. At 150 % text the title wraps
// before anything truncates; RTL mirrors the order (flex + logical props).
//
// Today is in the startup chunk, so this file stays small: the ⋯ menu loads
// on demand and the back arrow is a CSS mask (625 KiB startup budget).
import { lazy, Suspense, type ReactNode } from 'react';
import { HeaderAvatar } from './HeaderAvatar';
import type { ActionSpec, MenuItem } from './types';
import './kit.css';

const MoreMenu = lazy(() => import('./Menu').then((m) => ({ default: m.MoreMenu })));

interface PageHeaderProps {
  title: string;
  /** Short date beside the title, optional. */
  date?: string;
  /** Subpages only: the control that goes back, with its tooltip. */
  back?: { label: string; onClick: () => void };
  /** The page's one primary action ("+ New", "+ Log"). */
  primary?: ActionSpec;
  /** Everything else goes in ⋯. */
  more?: MenuItem[];
  moreLabel?: string;
  /** The last slot. Defaults to LimeLog's avatar (opens Settings); null hides it. */
  end?: ReactNode;
}

export function PageHeader({ title, date, back, primary, more, moreLabel, end }: PageHeaderProps) {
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
      {primary && (
        <button type="button" className="kit-header__action" onClick={primary.onClick}>
          {primary.icon}
          <span>{primary.label}</span>
        </button>
      )}
      {more && more.length > 0 && (
        <Suspense fallback={<span className="kit-icon-btn" aria-hidden="true" />}>
          <MoreMenu label={moreLabel ?? title} items={more} />
        </Suspense>
      )}
      {end === undefined ? <HeaderAvatar to="/profile" /> : end}
    </header>
  );
}
