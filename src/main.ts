import './styles/index.css';
import { reportBootFailure } from './app/boot-error';
import { BUILD_ID } from './config/build';
import { detectLang, languageFromPath, loadLang } from './i18n';

document.getElementById('version')?.setAttribute('data-build', BUILD_ID);   // the handshake compares this id; the version number stays visible

// Dynamic imports: module evaluation (UI context) and boot() run inside the error boundary; boot() builds the host (createHost) and mounts the screens via wire().
// Start the language tables with the boot chunks instead of after them: createHost() needs the browser language, boot() the URL one.
for (const lang of new Set([detectLang(navigator.languages?.length ? navigator.languages : navigator.language), languageFromPath(location.pathname)])) if (lang) loadLang(lang).catch(() => { /* boot() asks again and reports the failure */ });
void Promise.all([import('./app/bootstrap'), import('./app/wiring')]).then(([b, w]) => b.boot(w.wire), reportBootFailure);
