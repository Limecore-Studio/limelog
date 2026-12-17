// B5 rows, B6 empty state, B7 section header with action.
import type { ReactNode } from 'react';
import { ChevronDown, Plus } from 'lucide-react';
import './kit.css';

interface SectionHeaderProps {
  label: string;
  /** A quiet "+ Add" at the end of the hairline. */
  addLabel?: string;
  onAdd?: () => void;
  collapsed?: boolean;
  onToggle?: () => void;
}

/** B7: label, a hairline that fills, and a quiet "+ Add". */
export function SectionHeader({ label, addLabel, onAdd, collapsed, onToggle }: SectionHeaderProps) {
  return (
    <div className="kit-section">
      {onToggle ? (
        <button type="button" className="kit-section__toggle" aria-expanded={!collapsed} onClick={onToggle}>
          <ChevronDown size={16} aria-hidden="true" className={collapsed ? 'kit-section__chev--closed' : undefined} />
          <h2 className="kit-section__label">{label}</h2>
        </button>
      ) : (
        <h2 className="kit-section__label">{label}</h2>
      )}
      <span className="kit-section__rule" aria-hidden="true" />
      {addLabel && onAdd && (
        <button type="button" className="kit-section__action" onClick={onAdd}>
          <Plus size={16} aria-hidden="true" />
          {addLabel}
        </button>
      )}
    </div>
  );
}

interface EmptyStateProps {
  icon?: ReactNode;
  text: string;
  actionLabel?: string;
  onAction?: () => void;
  /** While data loads: three skeleton rows instead. */
  loading?: boolean;
}

/** B6: dashed box, one sentence, one outlined action. */
export function EmptyState({ icon, text, actionLabel, onAction, loading }: EmptyStateProps) {
  if (loading) {
    return (
      <div className="kit-skeleton" aria-busy="true">
        <span /><span /><span />
      </div>
    );
  }
  return (
    <div className="kit-empty">
      {icon && <span className="kit-empty__icon" aria-hidden="true">{icon}</span>}
      <p className="kit-empty__text">{text}</p>
      {actionLabel && onAction && (
        <button type="button" className="kit-btn kit-btn--outline" onClick={onAction}>
          {actionLabel}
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
  /** The row's ⋯ (a RowActions). */
  actions?: ReactNode;
  trailing?: ReactNode;
}

export function ListRow({ title, meta, tag, onClick, actions, trailing }: ListRowProps) {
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
      {actions}
    </div>
  );
}
