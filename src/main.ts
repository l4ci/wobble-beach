import './styles/index.css';
import { reportBootFailure } from './app/boot-error';
import { BUILD_ID } from './config/build';

document.getElementById('version')?.setAttribute('data-build', BUILD_ID);   // der Handshake vergleicht diese ID; sichtbar bleibt die Versionsnummer

// Dynamischer Import: Screens mounten bei der Modulauswertung; nur so landet ein Wurf dort in der Fehlergrenze.
void import('./app/bootstrap').then(m => m.boot(), reportBootFailure);
