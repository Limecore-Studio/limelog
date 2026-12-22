// Safari before 16.4 cannot parse a regex lookbehind, and a parse error takes
// the whole chunk with it: on the web, the screen that imports it never opens.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';

describe('the sources', () => {
  it('use no regex lookbehind', () => {
    const offenders = (readdirSync('src', { recursive: true }) as string[])
      .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
      .filter((f) => /\(\?<[=!]/.test(readFileSync(`src/${f}`, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
