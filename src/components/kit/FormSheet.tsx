// B2 form container (FormSheet in the shared API). Phone: a full-screen form with ✕ and a title at the top,
// the fields, Delete at the very end of edit forms, and a sticky action bar
// (Cancel + one verb) that stays above the keyboard. The top-bar Save is not
// built: it waits on an owner decision (review pass 2, item 2).
//
// Validation: the primary button is never disabled to signal missing input.
// onSubmit returns false when something is invalid; the form then scrolls to
// and focuses the first field marked aria-invalid. Closing after an edit asks
// "Discard changes?".
import { useCallback, useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useConfirm } from '@/components/confirmContext';
import { useOverlayOpen } from './useOverlayOpen';
import { onBack } from '@/lib/backStack';
import './kit.css';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

/** Tab goes round the form, and through the Undo bar when one is up. */
function keepTabInside(e: KeyboardEvent, form: HTMLElement | null) {
  if (!form) return;
  const inside = [...form.querySelectorAll<HTMLElement>(FOCUSABLE)];
  const bar = [...document.querySelectorAll<HTMLElement>('.undo-bar button')];
  if (!inside.length) return;
  const at = document.activeElement as HTMLElement;
  const step = e.shiftKey ? -1 : 1;
  const edge = (list: HTMLElement[]) => list[step === 1 ? 0 : list.length - 1];
  const leaving = (list: HTMLElement[]) => at === list[step === 1 ? list.length - 1 : 0];
  let to: HTMLElement | undefined;
  if (bar.includes(at)) to = leaving(bar) ? edge(inside) : undefined;
  else if (!form.contains(at)) to = edge(inside);
  else if (leaving(inside)) to = edge(bar.length ? bar : inside);
  if (!to) return;
  e.preventDefault();
  to.focus();
}

interface FormSheetProps {
  title: string;
  /** True once anything was edited: closing then asks first. */
  dirty: boolean;
  onClose: () => void;
  /** Return false to keep the form open (invalid input). */
  onSubmit: () => boolean | Promise<boolean>;
  submitLabel: string;
  /** Body of "Discard changes?", naming the thing being edited. */
  discardText?: string;
  /** Edit forms: "Delete restriction". Confirms first, then calls onDelete. */
  deleteLabel?: string;
  onDelete?: () => void;
  /** Body of the delete confirm; defaults to "This can't be undone." */
  deleteText?: string;
  /** LimeLog forms are full screen on the phone; kept for API parity. */
  variant?: 'auto' | 'sheet' | 'full' | 'dialog' | 'side';
  children: ReactNode;
}

export function FormSheet({ title, dirty, onClose, onSubmit, submitLabel, discardText, deleteLabel, onDelete, deleteText, children }: FormSheetProps) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const body = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useOverlayOpen(true);

  const tryClose = useCallback(async () => {
    if (dirty) {
      const ok = await confirm({
        title: t('kit.discardTitle'),
        message: discardText ?? t('kit.discardBody'),
        confirmLabel: t('kit.discard'),
        cancelLabel: t('kit.keepEditing'),
      });
      if (!ok) return;
    }
    onClose();
  }, [dirty, confirm, t, discardText, onClose]);

  // tryClose changes when `dirty` flips; keep it in a ref so the focus effect
  // runs on mount only. Depending on it moved focus back to the first field on
  // the first keystroke in any other field (#234 review).
  const tryCloseRef = useRef(tryClose);
  useEffect(() => {
    tryCloseRef.current = tryClose;
  });

  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    const first = body.current?.querySelector<HTMLElement>('[data-autofocus]') ?? body.current?.querySelector<HTMLElement>('input, textarea, button');
    first?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      // A sheet or a question over the form handles its own keys.
      if (document.querySelector('.kit-scrim:not(.kit-form-scrim), .cfd-backdrop')) return;
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        void tryCloseRef.current();
      }
      if (e.key === 'Tab') keepTabInside(e, panel.current);
    };
    document.addEventListener('keydown', onKey);
    // limelog#239: Android Back closes the form as Esc does, so a dirty one
    // asks "Discard changes?" first.
    const offBack = onBack(() => void tryCloseRef.current());
    return () => {
      offBack();
      document.removeEventListener('keydown', onKey);
      back?.focus?.();
    };
  }, []);

  // A press that began inside the form and ended outside it (selecting text)
  // is not a tap on the scrim.
  const pressedOutside = useRef(false);

  const submit = async () => {
    if (await onSubmit()) return;
    // Let the error messages render, then take the user to the first one.
    requestAnimationFrame(() => {
      const bad = body.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
      bad?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      bad?.focus({ preventScroll: true });
    });
  };

  // limelog#355 (LL-7): full screen on the phone, a dialog from 769 px.
  return createPortal(
    <div
      className="kit-scrim kit-scrim--center kit-form-scrim"
      onPointerDown={(e) => { pressedOutside.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (e.target === e.currentTarget && pressedOutside.current) void tryClose(); }}
    >
    <div ref={panel} className="kit-form" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="kit-form__top">
        <h1 id={titleId} className="kit-form__title">{title}</h1>
        <button type="button" className="kit-icon-btn" aria-label={t('common.close')} title={t('common.close')} onClick={() => void tryClose()}>
          <X size={22} aria-hidden="true" />
        </button>
      </div>
      <form
        className="kit-form__body"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div ref={body} className="kit-form__fields">
          {children}
          {onDelete && deleteLabel && (
            <button
              type="button"
              className="kit-btn kit-btn--danger-text"
              onClick={async () => {
                if (await confirm({ title: t('kit.deleteTitle', { label: deleteLabel }), message: deleteText ?? t('kit.deleteBody'), confirmLabel: deleteLabel })) onDelete();
              }}
            >
              <Trash2 size={18} aria-hidden="true" />
              {deleteLabel}
            </button>
          )}
        </div>
        <div className="kit-actionbar">
          <button type="button" className="kit-btn kit-btn--text" onClick={() => void tryClose()}>{t('common.cancel')}</button>
          <button type="submit" className="kit-btn kit-btn--primary">{submitLabel}</button>
        </div>
      </form>
    </div>
    </div>,
    document.body,
  );
}
