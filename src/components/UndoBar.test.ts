// @vitest-environment jsdom
// limelog#355 (LL-2): the bar's eight seconds, and what makes a delete final.
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLanguage } from '@/i18n';
import { UndoBar } from './UndoBar';
import { offerUndo, useUndoStore } from './undo';

beforeAll(async () => {
  await setLanguage('en');
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root;
beforeEach(async () => {
  vi.useFakeTimers();
  root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => root.render(createElement(UndoBar)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
  vi.useRealTimers();
});

const bar = () => document.querySelector<HTMLElement>('.undo-bar');
const wait = (ms: number) => act(async () => { vi.advanceTimersByTime(ms); });
async function offer(name: string) {
  const restore = vi.fn();
  await act(async () => offerUndo('undo.removed', { name }, restore));
  return restore;
}
const hold = (type: 'focusin' | 'focusout') => act(async () => {
  bar()!.querySelector('button')!.dispatchEvent(new FocusEvent(type, { bubbles: true }));
});

describe('the undo bar', () => {
  it('names what went, in a live region, and puts it back', async () => {
    const restore = await offer('Back Squat');
    expect(bar()!.querySelector('.undo-bar__text')!.textContent).toBe('“Back Squat” removed');
    expect(bar()!.querySelector('.undo-bar__name')!.textContent).toBe('Back Squat');
    expect(bar()!.closest('[role="status"]')).not.toBeNull();
    await act(async () => bar()!.querySelector('button')!.click());
    expect(restore).toHaveBeenCalledTimes(1);
    expect(bar()).toBeNull();
  });

  it('a set has no name to cut short', async () => {
    await act(async () => offerUndo('undo.set', { n: 2 }, () => {}));
    expect(bar()!.querySelector('.undo-bar__text')!.textContent).toBe('Set 2 deleted');
  });

  it('goes after eight seconds', async () => {
    await offer('A');
    await wait(7999);
    expect(bar()).not.toBeNull();
    await wait(1);
    expect(bar()).toBeNull();
  });

  it('waits while it holds focus, then gives at least three seconds', async () => {
    await offer('A');
    await wait(7000);
    await hold('focusin');
    await wait(60_000);
    expect(bar()).not.toBeNull();
    await hold('focusout');
    await wait(2999);
    expect(bar()).not.toBeNull();
    await wait(1);
    expect(bar()).toBeNull();
  });

  it('a second delete replaces the first, with its own eight seconds', async () => {
    const first = await offer('A');
    await wait(6000);
    const second = await offer('B');
    await wait(6000);
    expect(bar()!.textContent).toContain('B');
    await act(async () => bar()!.querySelector('button')!.click());
    expect(second).toHaveBeenCalled();
    expect(first).not.toHaveBeenCalled();
  });

  it('is gone once the app is hidden', async () => {
    await offer('A');
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(bar()).toBeNull();
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  });

  it('is gone when the screen is left', async () => {
    await offer('A');
    await act(async () => root.unmount());
    expect(useUndoStore.getState().offer).toBeNull();
    root = createRoot(document.body.appendChild(document.createElement('div')));
  });
});
