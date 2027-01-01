import { SCREEN_SHAPES, TOUCH_CONTROLS, TOUCH_SIZE, TOUCH_VISIBILITY, type TouchLayout, type TouchPlace } from '../config/touch-layout';
import { KEYS } from './keys';
import type { KeyValueStore } from './kv-repository';

/** Own places of the touch controls (#3247). A key of its own: this device only, never in the settings, the account sync or an export. */
const VERSION = 1;
/** No screen is this large; a bigger distance is junk. */
const FAR = 20000;
/** A centre in the free strip (#3264) lies right of the right safe edge: at most about the inset of that strip. */
const INTO_STRIP = 100;

const within = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && v >= lo && v <= hi;
const record = (v: unknown): Record<string, unknown> => v && typeof v === 'object' ? v as Record<string, unknown> : {};

function decodePlace(v: unknown): TouchPlace | null {
  const { h, v: edge, x, y, s, o } = record(v);
  if ((h !== 'l' && h !== 'r') || (edge !== 't' && edge !== 'b')) return null;
  if (!within(x, h === 'r' ? -INTO_STRIP : 0, FAR) || !within(y, 0, FAR) || !within(s, TOUCH_SIZE.min, TOUCH_SIZE.max) || !within(o, TOUCH_VISIBILITY.min, TOUCH_VISIBILITY.max)) return null;
  return { h, v: edge, x, y, s, o };
}

export const emptyTouchLayout = (): TouchLayout => ({ landscape: {}, portrait: {} });

/** Broken data, of the whole blob or of one control, gives the standard place: the control is left out. */
export function decodeTouchLayout(raw: string | null): TouchLayout {
  const out = emptyTouchLayout();
  let data: Record<string, unknown>;
  try { data = record(JSON.parse(raw ?? 'null')); } catch { return out; }
  if (data.version !== VERSION) return out;
  for (const shape of SCREEN_SHAPES) for (const control of TOUCH_CONTROLS) {
    const place = decodePlace(record(data[shape])[control]);
    if (place) out[shape][control] = place;
  }
  return out;
}

export const encodeTouchLayout = (layout: TouchLayout): string => JSON.stringify({ version: VERSION, ...layout });

export interface TouchLayoutStore {
  /** The same object until the next `save`. */
  load(): TouchLayout;
  /** False when the device refuses the write; the arrangement still holds for this session. */
  save(layout: TouchLayout): boolean;
}
export function createTouchLayoutStore(kv: Pick<KeyValueStore, 'get' | 'set'>): TouchLayoutStore {
  let held: TouchLayout | null = null;
  return {
    // Site storage may be blocked or full: the input reads this every frame, so a failed read means the standard places.
    load() {
      if (!held) try { held = decodeTouchLayout(kv.get(KEYS.touchLayout)); } catch { held = emptyTouchLayout(); }
      return held;
    },
    save(layout) {
      held = layout;
      try { kv.set(KEYS.touchLayout, encodeTouchLayout(layout)); return true; } catch { return false; }
    },
  };
}
