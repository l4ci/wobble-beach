export const W = 800, H = 600, GROUND = 500;
export const INK = '#1d2340';   // Umriss-Farbe im Jelly-Stil (wie --ink im Menü)
export const NET_X = 400, NET_W = 14, NET_TOP = 318;
export const BALL_R0 = 28, BALL_G0 = 0.28, HIT_SPEED = 13.2, MAX_FALL = 18;
export const BLOB_R_LOW = 31, BLOB_R_UP = 23, BLOB_LOW_Y = 31, BLOB_UP_Y = 70;
export const BLOB_SPEED = 5.46, BLOB_JUMP = -14.2, BLOB_G0 = 0.62, BLOB_G_HOLD0 = 0.42;
export const DEFAULT_MAX_TOUCHES = 3;
/** Sentinel der Berührungsgrenze im Eigenen Modus: so viele Berührungen gelten als unbegrenzt (mit den Regelfeldern in `@wobble/shared`). */
export { TOUCHES_UNLIMITED } from '@wobble/shared/protocol';
/** Simulationsschritte pro Sekunde (Tempo-Faktor 1). */
export const TICK_HZ = 60;
/** Mindestvorsprung bei Verlängerung: Ein Satz endet erst bei so vielen Punkten Abstand. */
export const DEUCE_MARGIN = 2;
/** Neigungssteuerung (#132): Winkel gegen die Neutrallage, bis zu dem die Figur steht (Totzone) bzw. voll läuft (Vollausschlag). */
export const TILT_DEAD_DEG = 3;
export const TILT_FULL_DEG = 15;
/** Effects volume steps 0 (silent) to 10 (full); full is the loudness before the setting existed. */
export const MAX_VOLUME = 10;
export const DEFAULT_TILT_SENSITIVITY = 5;
/** In-game zoom-out (#1559): the court never shrinks below this share of Default nor below this width in CSS px. */
export const VIEW_ZOOM_MIN = 0.5;
export const VIEW_ZOOM_MIN_COURT_PX = 480;
/** A profile that has finished this many games no longer sees the start-of-match control hint (#1358). */
export const CONTROL_HINT_GAME_LIMIT = 10;

/** Catch-up (#1696): share of its run speed the leader loses per point of lead in the set, and the most it can lose. */
export const CATCHUP_STEP = 0.05;
export const CATCHUP_MAX = 0.25;

/** Speed-up rally (#1697): share of the first hit's speed each further touch adds, and the most a rally reaches (double speed). */
export const RALLY_STEP = 0.05;
export const RALLY_MAX = 2;
