// limelog#357: Cast Iron's accent carries text and marks controls. This reads
// the real stylesheet, so a colour that drops below WCAG AA fails here.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const css = readFileSync(new URL('./cast-iron.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = new Map([...css.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));

const hex = (name: string): string => {
  const value = tokens.get(name)!;
  return value.startsWith('var(') ? hex(value.slice(4, -1)) : value;
};
const luminance = (colour: string) => [1, 3, 5]
  .map((i) => parseInt(colour.slice(i, i + 2), 16) / 255)
  .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a: string, b: string) => {
  const [hi, lo] = [luminance(hex(a)), luminance(hex(b))].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// The dark text written on the accent: the kit button (--on-accent), the old
// button (--text-inverse), and Finish workout and Start rest (--bg-base).
// Hover swaps the fill to --accent-hot; pressing only scales.
it.each(['--on-accent', '--text-inverse', '--bg-base'])('%s is readable on the accent fill', (text) => {
  expect(ratio(text, '--accent')).toBeGreaterThanOrEqual(4.5);
  expect(ratio(text, '--accent-hot')).toBeGreaterThanOrEqual(4.5);
});

it.each(['--bg-base', '--bg-surface', '--bg-raised', '--bg-overlay'])('the accent stands out from %s as a control', (bg) => {
  expect(ratio('--accent', bg)).toBeGreaterThanOrEqual(3);
});
