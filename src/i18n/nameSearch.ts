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
