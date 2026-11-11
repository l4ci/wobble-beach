// Language tables load on demand in the app. Unit tests read text synchronously, so load both once up front.
import { LANGS, loadLang } from '../../src/i18n';

await Promise.all(LANGS.map(loadLang));
