import { expect, it } from 'vitest';
import { weekStartFor } from './weekStart';

// limelog#352: Chinese starts on Monday, Portuguese on Sunday, Arabic on Saturday.
it.each([['zh', 1], ['pt', 0], ['ar', 6], ['en', 0], ['en-GB', 1], ['fi', 1]])('%s starts on day %i', (locale, day) => {
  expect(weekStartFor(locale)).toBe(day);
});
