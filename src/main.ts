import './styles/index.css';
import { reportBootFailure } from './app/boot-error';

// Dynamische Imports: Modulauswertung (host.ts, UI-Kontext) und boot() laufen in der Fehlergrenze; Screens mountet boot() über wire().
void Promise.all([import('./app/bootstrap'), import('./app/wiring')]).then(([b, w]) => b.boot(w.wire), reportBootFailure);
