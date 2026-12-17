// Android Back closes the topmost overlay before it navigates (limelog#239).
// Each open overlay registers how it closes, exactly as Esc closes it: the
// confirm dialog cancels, a FormSheet goes through its discard check, a Sheet
// or ⋯ menu closes. Overlays open on top of each other, so the last one
// registered is the one on top (a confirm is always above what opened it).
// Only with nothing open does Back do what the WebView did before: history
// back, or leave the app at the root.
//
// The Capacitor listener is added when the first overlay opens, not at
// startup: until then Back keeps the WebView's own behaviour, which is right
// with nothing open, and this module stays out of the startup chunk.
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';

type Closer = () => void;
const stack: Closer[] = [];
let listening = false;

function listen(): void {
  if (listening || !Capacitor.isNativePlatform()) return;
  listening = true;
  void App.addListener('backButton', ({ canGoBack }) =>
    handleBack(canGoBack, () => window.history.back(), () => void App.exitApp()));
}

/** Register an open overlay; call the returned function when it closes. */
export function onBack(close: Closer): () => void {
  listen();
  stack.push(close);
  return () => {
    const i = stack.lastIndexOf(close);
    if (i >= 0) stack.splice(i, 1);
  };
}

/** One Android Back press. */
export function handleBack(canGoBack: boolean, back: () => void, exit: () => void): void {
  const top = stack[stack.length - 1];
  if (top) top();
  else if (canGoBack) back();
  else exit();
}

/** Whether `close` is the topmost entry: nothing has opened over it. */
export function isTopBack(close: Closer): boolean {
  return stack[stack.length - 1] === close;
}
