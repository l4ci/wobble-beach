import './styles/index.css';
import { reportBootFailure } from './app/boot-error';
import { BUILD_ID } from './config/build';

document.getElementById('version')?.setAttribute('data-build', BUILD_ID);   // der Handshake vergleicht diese ID; sichtbar bleibt die Versionsnummer

// Dynamische Imports: Modulauswertung (host.ts, UI-Kontext) und boot() laufen in der Fehlergrenze; Screens mountet boot() über wire().
void Promise.all([import('./app/bootstrap'), import('./app/wiring')]).then(([b, w]) => b.boot(w.wire), reportBootFailure);
