// Texts load on demand in the app, in parts. Unit tests read them synchronously, so load every language whole up front.
import { LANGS, loadAdminTexts, loadLang, loadLateTexts } from '../../src/i18n';

await Promise.all([loadLateTexts(), loadAdminTexts()]);
await Promise.all(LANGS.map(loadLang));
