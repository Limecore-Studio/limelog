// limelog#250 — the `setx.*` strings (the Settings list's summaries), loaded
// with Settings instead of at startup: en.json is in the startup bundle,
// whose budget only goes down. Same mechanism as consentStrings.ts.
// keys.test.ts counts these keys as present.
import i18n from 'i18next';
import STRINGS from './settingsStrings.json';

function register(lng: string) {
  const strings = (STRINGS as Record<string, Record<string, string>>)[lng];
  if (!strings || !i18n.hasResourceBundle(lng, 'translation')) return;
  i18n.addResourceBundle(lng, 'translation', { setx: strings }, true, true);
}

const registerAll = () => Object.keys(STRINGS).forEach(register);
if (i18n.isInitialized) registerAll();
else i18n.on('initialized', registerAll);
i18n.on('languageChanged', register);
