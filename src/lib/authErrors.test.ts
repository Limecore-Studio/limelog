import { expect, it } from 'vitest';
import i18n, { i18nReady, setLanguage, SUPPORTED_LANGS } from '@/i18n';
import { translateAuthError } from './authErrors';

// limelog#352: reusing the old password on "Set a new password" showed GoTrue's
// English line in every language.
it('says in every language that the password is the current one', async () => {
  await i18nReady;
  const seen = new Set<string>();
  for (const lang of SUPPORTED_LANGS) {
    await setLanguage(lang);
    for (const err of [{ code: 'same_password' }, { message: 'New password should be different from the old password.' }]) {
      const text = translateAuthError(err, i18n.t)!;
      expect(text).not.toBe('si.errSamePassword');
      expect(text).not.toContain('should be different');
      seen.add(text);
    }
  }
  expect(seen.size).toBe(SUPPORTED_LANGS.length);
});
