import { describe, it, expect, vi } from 'vitest';
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(), exitApp: vi.fn() } }));

import { onBack, handleBack } from './backStack';

// limelog#239: Android Back closes the topmost overlay first; only with none
// open does it go back in history, or leave the app at the root.
describe('handleBack', () => {
  it('closes the topmost overlay, then the one under it, then navigates', () => {
    const calls: string[] = [];
    const back = vi.fn();
    const exit = vi.fn();
    const offForm = onBack(() => calls.push('form'));
    const offConfirm = onBack(() => calls.push('confirm')); // opened over the form

    handleBack(true, back, exit);
    expect(calls).toEqual(['confirm']);
    offConfirm(); // the confirm closed

    handleBack(true, back, exit);
    expect(calls).toEqual(['confirm', 'form']);
    offForm(); // the form closed

    handleBack(true, back, exit);
    expect(back).toHaveBeenCalledTimes(1);
    expect(exit).not.toHaveBeenCalled();
  });

  it('leaves the app at the root with nothing open', () => {
    const back = vi.fn();
    const exit = vi.fn();
    handleBack(false, back, exit);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(back).not.toHaveBeenCalled();
  });

  it('a dirty form that stays open (Keep editing) stays on the stack', () => {
    const tryClose = vi.fn(); // asks "Discard changes?"; the user keeps editing
    const back = vi.fn();
    const off = onBack(tryClose);
    handleBack(true, back, vi.fn());
    handleBack(true, back, vi.fn());
    expect(tryClose).toHaveBeenCalledTimes(2);
    expect(back).not.toHaveBeenCalled();
    off();
  });

  it('removing an overlay out of order leaves the others in place', () => {
    const a = vi.fn();
    const b = vi.fn();
    const offA = onBack(a);
    const offB = onBack(b);
    offA();
    handleBack(true, vi.fn(), vi.fn());
    expect(b).toHaveBeenCalledTimes(1);
    expect(a).not.toHaveBeenCalled();
    offB();
  });
});
