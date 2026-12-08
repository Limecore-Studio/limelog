// v1.24 (limelog#197) — the parts of i18n/names.ts that only lazy screens
// (Library, Program, the exercise pickers) use, kept out of the startup chunk.
import i18n from 'i18next';
import { exerciseLabel } from './names';

/** Search: the shown name or the stored one, so a German user typing "squat"
 *  or "Kniebeuge" finds the same exercise. `q` is already lower case. */
export const exerciseMatches = (name: string, q: string) =>
  exerciseLabel(name).toLowerCase().includes(q) || name.toLowerCase().includes(q);

/** Sort by the name as shown, in the app's language. */
export const byExerciseLabel = (a: { name: string }, b: { name: string }) =>
  exerciseLabel(a.name).localeCompare(exerciseLabel(b.name), i18n.language);

/** As `shownName`, for a program's description. */
export const shownDesc = (p: { description?: string; descKey?: string }) =>
  p.descKey ? i18n.t(p.descKey) : p.description;

// v1.24 (limelog#217) — built-in muscle labels ("Quads", "Chest"), the same
// way: shown in the app's language, stored value unchanged (the swap ranking
// compares it, and a muscle the user typed is theirs). Same lazy callers as
// the helpers above, so they share this module.
/** The i18n key of a built-in muscle value: 'Posterior Chain' → 'muscle.PosteriorChain'. */
export const muscleKey = (muscle: string) => 'muscle.' + muscle.replace(/[^A-Za-z0-9]/g, '');

/** A stored muscle as shown. A built-in value (exactly the English one the
 *  library seeds) shows in the app's language; anything the user typed shows
 *  as typed. */
export function muscleLabel(muscle: string): string {
  if (!muscle) return muscle;
  const key = muscleKey(muscle);
  return i18n.getResource('en', 'translation', key) === muscle ? i18n.t(key) : muscle;
}

/** Search: the shown muscle or the stored one. `q` is already lower case. */
export const muscleMatches = (muscle: string, q: string) =>
  muscleLabel(muscle).toLowerCase().includes(q) || muscle.toLowerCase().includes(q);
