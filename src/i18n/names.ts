// v1.24 (limelog#197) — built-in exercise names and starter-program names in
// the app's language, at display time only. What is stored and synced does not
// change: `sets.exercise` is still the English built-in name NCC reads and the
// recovery pull matches on, and a starter session keeps the name it was
// created with (it is pushed as `session_type`).
import i18n from 'i18next';

/** The i18n key of a built-in exercise, from its English name:
 *  'Cable Row (Seated)' → 'exn.CableRowSeated'. */
export const exerciseKey = (name: string) => 'exn.' + name.replace(/[^A-Za-z0-9]/g, '');

/** A stored exercise name as shown. A built-in one (exactly its English name,
 *  as seeded and synced) shows in the app's language. A renamed or custom one
 *  is the user's own and shows as stored. */
export function exerciseLabel(name: string): string {
  const key = exerciseKey(name);
  return i18n.getResource('en', 'translation', key) === name ? i18n.t(key) : name;
}

/** A program, phase or session name as shown. A starter one carries the i18n
 *  key it was made from (`nameKey`), so it follows the app's language until
 *  the user renames it, which drops the key. */
export const shownName = (x: { name: string; nameKey?: string }) => (x.nameKey ? i18n.t(x.nameKey) : x.name);

