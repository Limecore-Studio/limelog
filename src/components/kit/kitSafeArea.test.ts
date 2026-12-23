// Owner's phone check of 2.0.0: a form's buttons touched the status bar and the
// navigation bar.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./kit.css', import.meta.url), 'utf8');

describe('forms and sheets clear the phone\'s bars', () => {
  it('the form header starts below the status bar, with room', () => {
    expect(css).toMatch(/\.kit-form__top \{[^}]*calc\(8px \+ env\(safe-area-inset-top/);
  });
  it('the form buttons end above the navigation bar, with room', () => {
    expect(css).toMatch(/\.kit-form \.kit-actionbar \{[^}]*calc\(12px \+ max\(/);
  });
});
