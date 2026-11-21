import './styles/index.css';
import { reportBootFailure } from './app/boot-error';
import { BUILD_ID } from './config/build';
import { detectLang, languageFromPath, loadLang } from './i18n';

document.getElementById('version')?.setAttribute('data-build', BUILD_ID);   // der Handshake vergleicht diese ID; sichtbar bleibt die Versionsnummer

// Dynamische Imports: Modulauswertung (UI-Kontext) und boot() laufen in der Fehlergrenze; boot() baut den Host (createHost) und mountet die Screens über wire().
// Start the language tables with the boot chunks instead of after them: createHost() needs the browser language, boot() the URL one.
for (const lang of new Set([detectLang(navigator.languages?.length ? navigator.languages : navigator.language), languageFromPath(location.pathname)])) if (lang) loadLang(lang).catch(() => { /* boot() asks again and reports the failure */ });
void Promise.all([import('./app/bootstrap'), import('./app/wiring')]).then(([b, w]) => b.boot(w.wire), reportBootFailure);
