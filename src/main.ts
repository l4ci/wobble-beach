import './styles/index.css';
import { reportBootFailure } from './app/boot-error';

// Dynamischer Import: Screens mounten bei der Modulauswertung; nur so landet ein Wurf dort in der Fehlergrenze.
void import('./app/bootstrap').then(m => m.boot(), reportBootFailure);
