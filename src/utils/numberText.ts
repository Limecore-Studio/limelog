// limelog#344 — the text of a number field. <input type="number"> drops a comma
// on a device set to English, so a typed "82,5" reached the app as 825.

/** Arabic digits, and the other ways a keyboard writes the decimal mark. */
const plain = (s: string) => s
  .replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) & 0xf))
  .replace(/[\u066B\u060C\uFF0C\uFF0E\u3002]/g, '.');

/** Digits with one dot or comma; a pasted unit is dropped. */
const FIELD_TEXT = /^\s*(\d*(?:[.,]\d*)?)\s*(?:kg|lbs?|cm|km|mi|in)?\s*$/i;

/** What a number field holds once the user has changed it to `raw`, or null
 *  when the change is not taken (a letter, a sign, a second separator). */
export function cleanNumberText(raw: string, whole = false): string | null {
  const m = FIELD_TEXT.exec(plain(raw));
  if (!m) return null;
  // A part of a whole number does not count (limelog#295). The separator stays,
  // so "8,5" reps cannot turn into 85.
  return whole ? m[1].replace(/([.,])\d*$/, '$1') : m[1];
}

/** The number a field's text stands for; null for empty or a lone separator. */
export function parseNumberText(text: string): number | null {
  const n = Number(text.replace(',', '.'));
  return text === '' || !Number.isFinite(n) ? null : n;
}

/** The arrow keys, as <input type="number"> steps: onto the next step counted
 *  from `min`, never past `min` or `max`. */
export function stepNumberText(text: string, dir: 1 | -1, step: number, min = 0, max = Infinity): string {
  const n = parseNumberText(text) ?? 0;
  const steps = (n - min) / step;
  const onStep = Math.abs(steps - Math.round(steps)) < 1e-6;
  const next = onStep ? n + dir * step : min + (dir > 0 ? Math.ceil(steps) : Math.floor(steps)) * step;
  return String(Math.round(Math.min(max, Math.max(min, next)) * 1000) / 1000);
}
