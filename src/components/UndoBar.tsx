// limelog#355 (LL-2) — `“Squat” removed · Undo`, for eight seconds. The page
// that deletes renders this; leaving the page, or hiding the app, makes the
// delete final.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { dismissUndo, useUndoStore, type UndoOffer } from './undo';
import './UndoBar.css';

const UNDO_MS = 8000;
/** What is left after the bar has been held, at least. */
const RESUME_MS = 3000;
// Stands for the name while the sentence is translated, so it can be cut short
// on its own.
const NAME = '\u0001';

function Bar({ offer, bare }: { offer: UndoOffer; bare: boolean }) {
  const { t } = useTranslation();
  const [held, setHeld] = useState({ hover: false, focus: false });
  const paused = held.hover || held.focus;
  const left = useRef(UNDO_MS);

  useEffect(() => {
    if (paused) return;
    const started = Date.now();
    const timer = setTimeout(dismissUndo, left.current);
    return () => {
      clearTimeout(timer);
      left.current = Math.max(RESUME_MS, left.current - (Date.now() - started));
    };
  }, [paused]);

  const name = offer.params.name;
  const [before, after] = t(offer.textKey, { ...offer.params, ...(name === undefined ? {} : { name: NAME }) }).split(NAME);

  return (
    <div
      className={`undo-bar${bare ? ' undo-bar--bare' : ''}`}
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') setHeld((h) => ({ ...h, hover: true })); }}
      onPointerLeave={() => setHeld((h) => ({ ...h, hover: false }))}
      onFocus={() => setHeld((h) => ({ ...h, focus: true }))}
      onBlur={() => setHeld((h) => ({ ...h, focus: false }))}
    >
      <span className="undo-bar__text">
        <span className="undo-bar__fixed">{before}</span>
        {after !== undefined && (
          <>
            <span className="undo-bar__name">{name}</span>
            <span className="undo-bar__fixed">{after}</span>
          </>
        )}
      </span>
      {offer.restore && (
        <button type="button" onClick={() => { offer.restore?.(); dismissUndo(); }}>{t('common.undo')}</button>
      )}
    </div>
  );
}

/** `bare`: a screen without the tab bar. */
export function UndoBar({ bare = false }: { bare?: boolean }) {
  const offer = useUndoStore((s) => s.offer);

  useEffect(() => {
    const onHidden = () => { if (document.visibilityState === 'hidden') dismissUndo(); };
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      dismissUndo();
    };
  }, []);

  // On <body>: a transformed ancestor would pin `position: fixed` to itself.
  // The live region stays, so that a new bar in it is announced.
  return createPortal(
    <div role="status" aria-live="polite">
      {offer && <Bar key={offer.id} offer={offer} bare={bare} />}
    </div>,
    document.body,
  );
}
