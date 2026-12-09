import './styles/index.css';
import { reportBootFailure } from './app/boot-error';
import { BUILD_ID } from './config/build';
import { detectLang, languageFromPath, loadLang } from './i18n';

document.getElementById('version')?.setAttribute('data-build', BUILD_ID);   // the handshake compares this id; the version number stays visible

// Dynamic imports: module evaluation (UI context) and boot() run inside the error boundary; boot() builds the host (createHost) and mounts the screens via wire().
// Start the language table with the boot chunks instead of after them. A language path (/en/) decides the visit's language, so the
// browser language loads only at the root (#2163: a German browser on /en/ fetched the German table for nothing).
loadLang(languageFromPath(location.pathname) ?? detectLang(navigator.languages?.length ? navigator.languages : navigator.language)).catch(() => { /* boot() asks again and reports the failure */ });
void Promise.all([import('./app/bootstrap'), import('./app/wiring')]).then(([b, w]) => b.boot(w.wire), reportBootFailure);
