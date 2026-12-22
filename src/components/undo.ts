// limelog#355 (LL-2) — the one undo offer after a delete. The delete has
// already happened and is saved; this only keeps the way back for a while.
// Loaded with the screens that delete, not at startup.

import { create } from 'zustand';

export interface UndoOffer {
  /** New for every delete, so the bar's timer starts over. */
  id: number;
  /** An `undo.*` string. `{{name}}` in it is the part that may be cut short. */
  textKey: string;
  params: Record<string, string | number>;
  /** Without it the bar only says what happened. */
  restore?: () => void;
}

export const useUndoStore = create<{ offer: UndoOffer | null }>(() => ({ offer: null }));

let next = 0;

/** A second delete replaces the offer, which makes the first one final. */
export function offerUndo(textKey: string, params: UndoOffer['params'], restore: () => void): void {
  useUndoStore.setState({ offer: { id: ++next, textKey, params, restore } });
}

/** `Activity added`: the same bar, nothing to take back. */
export function showMessage(textKey: string): void {
  useUndoStore.setState({ offer: { id: ++next, textKey, params: {} } });
}

export function dismissUndo(): void {
  useUndoStore.setState({ offer: null });
}

/** After a row is deleted, focus moves to the row now in its place, or to the
 *  list's Add button when there is none. */
export function focusAfterDelete(list: Element | null, rows: string, index: number, add: string): void {
  requestAnimationFrame(() => {
    if (!list?.isConnected) return;
    const found = list.querySelectorAll<HTMLElement>(rows);
    const row = found[index] ?? found[found.length - 1];
    const target = row && !(row as HTMLButtonElement).disabled ? row : list.querySelector<HTMLElement>(add);
    target?.focus();
  });
}
