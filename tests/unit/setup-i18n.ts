// Texts load on demand in the app, in two parts. Unit tests read them synchronously, so load every language whole up front.
import { LANGS, loadLang, loadLateTexts } from '../../src/i18n';

await loadLateTexts();
await Promise.all(LANGS.map(loadLang));
