// B5: the anchored ⋯ menu. ↑/↓ move, Enter picks, Esc closes; focus returns
// to the anchor. RowActions and the header's ⋯ (MoreMenu) are built on it.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { MoreVertical } from 'lucide-react';
import type { MenuItem } from './types';
import { onBack } from '@/lib/backStack';
import './kit.css';

interface MenuProps {
  anchorRef: RefObject<HTMLElement | null>;
  items: MenuItem[];
  onClose: () => void;
  width?: number;
  id?: string;
}

export function Menu({ anchorRef, items, onClose, width, id }: MenuProps) {
  const list = useRef<HTMLDivElement>(null);
  // Ref, so a parent re-render (inline onClose) doesn't re-run the effect and
  // pull focus back to the first item (same fix as Sheet, #234 review).
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    list.current?.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus();
    const away = (e: PointerEvent) => {
      const n = e.target as Node;
      if (!list.current?.contains(n) && !anchorRef.current?.contains(n)) closeRef.current();
    };
    document.addEventListener('pointerdown', away);
    // limelog#239: Android Back closes the menu, as Esc does.
    const offBack = onBack(() => {
      closeRef.current();
      anchorRef.current?.focus();
    });
    return () => {
      offBack();
      document.removeEventListener('pointerdown', away);
    };
  }, [anchorRef]);

  const close = () => {
    onClose();
    anchorRef.current?.focus();
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const all = [...(list.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') ?? [])];
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); all[(at + 1) % all.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); all[(at - 1 + all.length) % all.length]?.focus(); }
    else if (e.key === 'Tab') close();
  };

  return (
    <div ref={list} id={id} role="menu" className="kit-menu__list" style={width ? { inlineSize: width } : undefined} onKeyDown={onKey}>
      {items.map((it) => (
        <button
          key={it.label}
          type="button"
          role="menuitem"
          disabled={it.disabled}
          className={`kit-menu__item${it.danger ? ' kit-menu__item--danger' : ''}`}
          onClick={() => {
            // Close and put focus back on the ⋯ first, then act: a confirm
            // opened by the action remembers the focused element and returns
            // focus there, which must not be this item (it unmounts).
            onClose();
            anchorRef.current?.focus();
            it.onSelect();
          }}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

/** A ⋯ button that opens a Menu. Used by the page header (lazily). */
export function MoreMenu({ label, items }: { label: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const id = useId();
  return (
    <div className="kit-menu" onClick={(e) => e.stopPropagation()}>
      <button
        ref={btn}
        type="button"
        className="kit-icon-btn"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        <MoreVertical size={20} aria-hidden="true" />
      </button>
      {open && <Menu id={id} anchorRef={btn} items={items} onClose={() => setOpen(false)} />}
    </div>
  );
}

interface RowActionsProps {
  /** Accessible name of the ⋯ button, e.g. "Bench press actions". */
  label: string;
  onEdit?: () => void;
  onDelete: () => void;
  editLabel?: string;
  /** Ends in "…": it opens the confirm dialog. */
  deleteLabel: string;
}

/** B5 row ⋯: Edit · Delete…. The row itself opens edit. */
export function RowActions({ label, onEdit, onDelete, editLabel, deleteLabel }: RowActionsProps) {
  const items: MenuItem[] = [];
  if (onEdit && editLabel) items.push({ label: editLabel, onSelect: onEdit });
  items.push({ label: deleteLabel, onSelect: onDelete, danger: true });
  return <MoreMenu label={label} items={items} />;
}
