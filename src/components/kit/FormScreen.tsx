// B2 form container, phone: a full-screen form with ✕ and a title at the top,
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
import type { ActionSpec } from './types';
import './kit.css';

interface FormScreenProps {
  title: string;
  /** True once anything was edited: closing then asks first. */
  dirty: boolean;
  onClose: () => void;
  /** Return false to keep the form open (invalid input). */
  onSubmit: () => boolean | Promise<boolean>;
  submitLabel: string;
  /** Edit forms: "Delete restriction". Confirms through the caller. */
  onDelete?: ActionSpec;
  /** Names the thing in "Your changes to this … won't be saved." */
  discardBody?: string;
  children: ReactNode;
}

export function FormScreen({ title, dirty, onClose, onSubmit, submitLabel, onDelete, discardBody, children }: FormScreenProps) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const body = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useOverlayOpen(true);

  const tryClose = useCallback(async () => {
    if (dirty) {
      const ok = await confirm({
        title: t('kit.discardTitle'),
        message: discardBody ?? t('kit.discardBody'),
        confirmLabel: t('kit.discard'),
        cancelLabel: t('kit.keepEditing'),
      });
      if (!ok) return;
    }
    onClose();
  }, [dirty, confirm, t, discardBody, onClose]);

  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    body.current?.querySelector<HTMLElement>('input, textarea, button')?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.kit-scrim, .cfd-backdrop')) {
        e.preventDefault();
        void tryClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      back?.focus?.();
    };
  }, [tryClose]);

  const submit = async () => {
    if (await onSubmit()) return;
    // Let the error messages render, then take the user to the first one.
    requestAnimationFrame(() => {
      const bad = body.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
      bad?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      bad?.focus({ preventScroll: true });
    });
  };

  return createPortal(
    <div className="kit-form" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="kit-form__top">
        <button type="button" className="kit-icon-btn" aria-label={t('common.close')} title={t('common.close')} onClick={() => void tryClose()}>
          <X size={22} aria-hidden="true" />
        </button>
        <h1 id={titleId} className="kit-form__title">{title}</h1>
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
          {onDelete && (
            <button type="button" className="kit-btn kit-btn--danger-text" onClick={onDelete.onClick}>
              <Trash2 size={18} aria-hidden="true" />
              {onDelete.label}
            </button>
          )}
        </div>
        <div className="kit-actionbar">
          <button type="button" className="kit-btn kit-btn--text" onClick={() => void tryClose()}>{t('common.cancel')}</button>
          <button type="submit" className="kit-btn kit-btn--primary">{submitLabel}</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
