// LimeLog#196 — numbers on screen in the app's language. `x.toFixed(1)` always
// writes a full stop, so a Finnish or German user read "82.5 kg" where their
// language writes "82,5 kg". Display only: inputs and stored values keep the
// full stop, because <input type="number"> and Number() expect it.
import i18n from '@/i18n';

/** The formatting locale, deliberately not the same value as the i18n resource
 *  language. i18n resolves to a bare code ('en'); the device reports a region
 *  ('en-GB', 'en-IN', 'pt-BR'). When the two agree on language, prefer the
 *  device's regional tag so a UK user keeps "26 Jul" and a US user gets
 *  "Jul 26" — both reading the same English strings. When the user has picked a
 *  language that differs from the device, the region no longer applies. */
export function formatLocale(): string {
  const lang = (i18n.language || 'en').split('-')[0];
  const nav = (typeof navigator !== 'undefined'
    && (navigator.languages?.[0] || navigator.language)) || '';
  return nav.split('-')[0] === lang ? nav : lang;
}

/**
 * A number with the locale's decimal and grouping marks. `digits` is the most
 * decimals shown; `fixed` shows exactly that many (for a column of values that
 * should line up, or a trend such as "+0.0"). Latin digits in every language:
 * the rest of the app (inputs, charts, timers) uses them, and mixing scripts
 * in one screen reads worse than either.
 */
export function formatNumber(n: number, digits = 1, fixed = false): string {
  return new Intl.NumberFormat(formatLocale(), {
    maximumFractionDigits: digits,
    minimumFractionDigits: fixed ? digits : 0,
    numberingSystem: 'latn',
  }).format(n);
}
