export const W = 800, H = 600, GROUND = 500;
export const SEA_TOP = 440, SEA_BOTTOM = 472;   // Sea strip from horizon to beach (dune strip when the sea is off)
export const SAND_TOP = 465;                    // Sand starts under the sea strip's lower edge
export const INK = '#1d2340';   // Jelly-style outline colour (like --ink in the menu)
/** Canvas font of the jelly lettering (labels, score, HUD lines) at `size` px. */
export const LABEL_FONT = (size: number): string => `${size}px "Luckiest Guy", "Arial Black", Impact, sans-serif`;
export const NET_X = 400, NET_W = 14, NET_TOP = 318;
export const BALL_R0 = 28, BALL_G0 = 0.28, HIT_SPEED = 13.2, MAX_FALL = 18;
export const BLOB_R_LOW = 31, BLOB_R_UP = 23, BLOB_LOW_Y = 31, BLOB_UP_Y = 70;
export const BLOB_SPEED = 5.46, BLOB_JUMP = -14.2, BLOB_G0 = 0.62, BLOB_G_HOLD0 = 0.42;
export const DEFAULT_MAX_TOUCHES = 3;
/** Touch-limit sentinel in Custom mode: this many touches counts as unlimited (with the rule fields in `@wobble/shared`). */
export { TOUCHES_UNLIMITED } from '@wobble/shared/protocol';
/** Simulation steps per second (speed factor 1). */
export const TICK_HZ = 60;
/** 3, 2, 1 after a pause (#2966): the whole countdown, at every match speed. */
export const RESUME_COUNTDOWN_MS = 2_000;
/** Minimum lead in overtime: a set ends only at this many points apart. */
export const DEUCE_MARGIN = 2;
/** Tilt control (#132): angle from the neutral position up to which the figure stands still (dead zone) or runs at full speed (full deflection). */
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
