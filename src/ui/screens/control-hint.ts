import { deviceLabel } from '../components/device-icons';
import type { TextKey } from '../../i18n';
import type { Device, TouchJump } from '../../config/types';
import type { Bindings, KeyBindings } from '../../config/bindings';
import { buttonLabel, keyLabel } from '../../config/binding-labels';
import { DEFAULT_BINDINGS } from '../../config/bindings';
import { applyI18n } from '../i18n-dom';
import { esc } from '../dom';
import { CROSS_ART } from './touch-sticks';
import { insertBefore } from './types';

/** Keep translations on text spans so language changes preserve the decorative drawing. */
const deviceKey = (device: Device, key: TextKey, title?: TextKey): string =>
  `<div class="key"${title ? ` data-i18n-title="${title}"` : ''}>${deviceLabel(device, '')}<span data-i18n="${key}"></span></div>`;


/** One keycap of a bound key (#838); Space keeps its translated span, so the default legend is unchanged. */
const keycap = (code: string | null): string => code === null ? ''
  : code === 'Space' ? '<div class="key" data-i18n="menu.ctrl.space"></div>' : `<div class="key">${esc(keyLabel(code))}</div>`;
const setLegend = (k: Readonly<KeyBindings>): KeyLegend => ({ left: keycap(k.left) + keycap(k.right), right: keycap(k.jump) + keycap(k.jump2) });

const MOUSE_HOLD = deviceKey('mouse', 'menu.ctrl.hold', 'menu.ctrl.holdLeftTitle');
const MOUSE_CLICK = deviceKey('mouse', 'menu.ctrl.leftClick', 'menu.ctrl.leftClickTitle');

/** Devices with their own keyboard/mouse legend (left box = move, right box = jump); others get the generic legend. */
const KEY_LEGEND: Partial<Record<Device, (b: Readonly<Bindings>) => KeyLegend>> = {
  wasd: b => setLegend(b.wasd),
  arrows: b => setLegend(b.arrows),
  mouse: () => ({ left: MOUSE_HOLD, right: MOUSE_CLICK }),
};

export interface KeyLegend { left: string; right: string }
/** Generic legend (auto, two players, tournament): arrow move keys, arrow jump plus the WASD second jump, and the mouse; the pre-#838 mix at defaults. */
const genericLegend = (b: Readonly<Bindings>): KeyLegend => ({
  left: keycap(b.arrows.left) + keycap(b.arrows.right) + MOUSE_HOLD,
  right: keycap(b.arrows.jump) + keycap(b.wasd.jump2) + MOUSE_CLICK,
});
/** Legend for the chosen device with its effective keys; any device without a keyboard/mouse legend (or none) gets the generic one. */
export function keyLegend(device: Device | null, bindings: Readonly<Bindings>): KeyLegend {
  const legend = device ? KEY_LEGEND[device] : undefined;
  return (legend ?? genericLegend)(bindings);
}
/** Hint side of a player by index (0 left, 1 right). */
export type HintSides = readonly [HintSide, HintSide];
/** Two people of a team (#3000) share a side: one legend each. */
export type HintSide = Device | null | readonly Device[];
const row = (keys: string, caption: TextKey): string => `<div class="hintrow"><div class="keys">${keys}</div><span data-i18n="${caption}"></span></div>`;
/**
 * Compact legend of one side when two people share the device (#2645): move and jump of the device that side steers
 * with, and nothing else. `auto` (every device steers) shows that side's default: WASD on the left, touch on the right.
 * A side nobody steers here (`null`) has no legend.
 */
export function sideLegend(device: HintSide, side: 0 | 1, b: Readonly<Bindings>): string {
  if (typeof device === 'object' && device) return device.map(d => `<div class="hintset">${sideLegend(d, side, b)}</div>`).join('');
  if (device === null) return '';
  const d = device === 'auto' ? (side === 0 ? 'wasd' : 'touch') : device;
  if (d === 'wasd' || d === 'arrows') { const k = setLegend(b[d]); return row(k.left, 'menu.ctrl.move') + row(k.right, 'menu.ctrl.jump'); }
  if (d === 'mouse') return row(MOUSE_HOLD, 'menu.ctrl.move') + row(MOUSE_CLICK, 'menu.ctrl.jump');
  if (d === 'gamepad') return row(deviceKey('gamepad', 'menu.ctrl.stickPad'), 'menu.ctrl.move') + row(padJumpLegend(b), 'menu.ctrl.jump');
  if (d === 'tilt') return row(deviceKey('tilt', 'menu.ctrl.tiltMove'), 'menu.ctrl.move') + row(deviceKey('touch', 'menu.ctrl.tap'), 'menu.ctrl.jump');
  return row(deviceKey('touch', 'menu.ctrl.drag'), 'menu.ctrl.move') + row(deviceKey('touch', 'menu.ctrl.tap'), 'menu.ctrl.jump');
}
/** Pad jump box: the bound jump button and, if set, the second one. */
export function padJumpLegend(b: Readonly<Bindings>): string {
  return `<div class="key">${deviceLabel('gamepad', buttonLabel(b.pad.jump ?? 0))}</div>`
    + (b.pad.jump2 === null ? '' : `<div class="key">${esc(buttonLabel(b.pad.jump2))}</div>`);
}

const html = (b: Readonly<Bindings>): string => {
  const kb = genericLegend(b);
  return `<div id="ctrlhint" class="off">
  <div class="hintbox" id="hintL">
    <div class="ghoststick touchonly"><div class="ghostknob"></div>${CROSS_ART}</div>
    <div class="keys kbonly">${kb.left}</div>
    <div class="keys padonly">${deviceKey('gamepad', 'menu.ctrl.stickPad')}</div>
    <div class="keys tiltonly">${deviceKey('tilt', 'menu.ctrl.tiltMove')}</div>
    <span data-i18n="menu.ctrl.move"></span>
    <span class="tjs" data-i18n="menu.ctrl.stickUp"></span>
  </div>
  <div class="hintbox" id="hintR">
    <div class="ghostjump touchonly">⤒</div>
    <div class="keys kbonly">${kb.right}</div>
    <div class="keys padonly">${padJumpLegend(b)}</div>
    <div class="keys tiltonly">${deviceKey('touch', 'menu.ctrl.tap')}</div>
    <span data-i18n="menu.ctrl.jump"></span>
  </div>
  <div class="hintside" id="hintP1" hidden></div>
  <div class="hintside" id="hintP2" hidden></div>
</div>`;
};

export interface ControlHintHandle {
  el: HTMLElement;
  /**
   * Shows the hint for 3 s after a match start; `visible` is false for bot-vs-bot. With `release` (a new player's first
   * match, #2160) it stays, larger and on the player's own half, until `release()` turns true (the first ball touch).
   */
  flash(visible: boolean, release?: () => boolean): void;
  /** True from the start of a visible hint until it has faded: the other match hints wait that long (#3158). */
  showing(): boolean;
  /** Shows the gamepad hint instead of the key/stick hint while a gamepad controls a side. */
  setGamepad(active: boolean): void;
  /** Tilt control (#132): "tilt"/"tap" instead of the ghost stick and jump arrow. */
  setTilt(active: boolean): void;
  /** Shows the legend of the one chosen device (solo, bot, online) with its bound keys; `null` returns to the generic legend. */
  setSelectedDevice(device: Device | null, bindings: Readonly<Bindings>): void;
  /**
   * Two people at one device (#2645): one legend per court half, each with the controls of that side's device, in
   * place of the move and jump boxes. `null` returns to the boxes of a single player.
   */
  setSides(sides: HintSides | null, bindings: Readonly<Bindings>): void;
  /** Court zoom of the match (1 = Default, #1559): the boxes follow the heads, which a smaller court moves towards the centre. */
  setCourtZoom(zoom: number): void;
  /** Touch variant of the jump (#131): with "stick" the hint also says stick up. */
  setTouchJump(mode: TouchJump): void;
  /** Fixed touch controls: ghost graphics sit at the real anchors even with auto-hide. */
  setTouchLayout(fixed: boolean): void;
}

/** Length of the opacity transition of `#ctrlhint` in `touch.css`. */
const FADE_MS = 400;

export function mountControlHint(): ControlHintHandle {
  const el = insertBefore('help', 'ctrlhint', html(DEFAULT_BINDINGS));
  const kbBoxes = ['#hintL', '#hintR'].map(id => el.querySelector<HTMLElement>(`${id} .kbonly`)!);
  const padJump = el.querySelector<HTMLElement>('#hintR .padonly')!;
  const sideBoxes = ['#hintP1', '#hintP2'].map(id => el.querySelector<HTMLElement>(id)!);
  applyI18n(el);
  /** One timer at a time: a new start drops the fade or the release check of the hint before it. */
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = (): void => { clearTimeout(timer); clearInterval(timer); timer = undefined; };
  /** Fades the hint out. `on` outlasts `off` by the fade, so the hint that comes next does not lie over the fading boxes (#3158);
   *  without a box its ghosts stop moving (#3160). */
  const fade = (): void => { stop(); el.classList.add('off'); timer = setTimeout(() => { el.classList.remove('on'); el.style.display = 'none'; }, FADE_MS); };
  return {
    el,
    setSelectedDevice(device, bindings) {
      const legend = keyLegend(device, bindings);
      kbBoxes[0].innerHTML = legend.left; kbBoxes[1].innerHTML = legend.right; padJump.innerHTML = padJumpLegend(bindings); applyI18n(el);
      el.classList.toggle('dev-touch', device === 'touch');
      el.classList.toggle('dev-kb', !!device && !!KEY_LEGEND[device]);
    },
    setSides(sides, bindings) {
      el.classList.toggle('two', !!sides);
      for (const i of [0, 1] as const) {
        const legend = sides ? sideLegend(sides[i], i, bindings) : '';
        sideBoxes[i].innerHTML = legend; sideBoxes[i].hidden = legend === '';
      }
      applyI18n(el);
    },
    setCourtZoom(zoom) { el.style.setProperty('--court-zoom', String(zoom)); },
    showing: () => el.classList.contains('on'),
    setGamepad(active) { el.classList.toggle('pad', active); },
    setTilt(active) { el.classList.toggle('tilt', active); },
    setTouchJump(mode) { el.classList.toggle('tj-stick', mode === 'stick'); },
    setTouchLayout(fixed) { el.classList.toggle('fixedctl', fixed); },
    flash(visible, release) {
      stop();
      el.style.display = visible ? '' : 'none'; el.classList.remove('off'); el.classList.toggle('on', visible);
      el.classList.toggle('held', visible && !!release);
      if (!visible) return;
      if (!release) { timer = setTimeout(fade, 3000); return; }
      timer = setInterval(() => { if (release()) fade(); }, 100);
    },
  };
}
