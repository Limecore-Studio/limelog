// B5 rows, B6 empty state, B7 section header with action.
import type { ReactNode } from 'react';
import { RowActions } from './Menu';
import type { ActionSpec, MenuItem } from './types';
import './kit.css';

/** B7: label, a hairline that fills, and a quiet "+ Add". */
export function SectionHeader({ label, action }: { label: string; action?: ActionSpec }) {
  return (
    <div className="kit-section">
      <h2 className="kit-section__label">{label}</h2>
      <span className="kit-section__rule" aria-hidden="true" />
      {action && (
        <button type="button" className="kit-section__action" onClick={action.onClick}>
          {action.icon}
          {action.label}
        </button>
      )}
    </div>
  );
}

/** B6: dashed box, one sentence, one outlined action (the same as the
 *  section header's "+ Add"). While data loads, show skeleton rows instead. */
export function EmptyBox({ icon, text, action }: { icon?: ReactNode; text: string; action?: ActionSpec }) {
  return (
    <div className="kit-empty">
      {icon && <span className="kit-empty__icon" aria-hidden="true">{icon}</span>}
      <p className="kit-empty__text">{text}</p>
      {action && (
        <button type="button" className="kit-btn kit-btn--outline" onClick={action.onClick}>
          {action.icon}
          {action.label}
        </button>
      )}
    </div>
  );
}

interface ListRowProps {
  title: ReactNode;
  meta?: ReactNode;
  /** A short caps tag after the title ("CUSTOM"). */
  tag?: string;
  /** Tap opens the item (edit). No pencil or × on rows. */
  onClick?: () => void;
  /** The ⋯ menu; deletes in it end in "…" and confirm first. */
  actions?: MenuItem[];
  actionsLabel?: string;
  trailing?: ReactNode;
}

export function ListRow({ title, meta, tag, onClick, actions, actionsLabel, trailing }: ListRowProps) {
  const body = (
    <>
      <span className="kit-row__main">
        <span className="kit-row__title">
          {title}
          {tag && <span className="kit-row__tag">{tag}</span>}
        </span>
        {meta && <span className="kit-row__meta">{meta}</span>}
      </span>
      {trailing}
    </>
  );
  return (
    <div className="kit-row">
      {onClick ? (
        <button type="button" className="kit-row__hit" onClick={onClick}>{body}</button>
      ) : (
        <div className="kit-row__hit">{body}</div>
      )}
      {actions && actions.length > 0 && <RowActions label={actionsLabel ?? ''} items={actions} />}
    </div>
  );
}
