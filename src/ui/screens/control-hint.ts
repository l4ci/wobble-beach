import { deviceLabel } from '../components/device-icons';
import type { TextKey } from '../../i18n';
import type { Device, TouchJump } from '../../config/types';
import type { Bindings, KeyBindings } from '../../config/bindings';
import { buttonLabel, keyLabel } from '../../config/binding-labels';
import { DEFAULT_BINDINGS } from '../../config/bindings';
import { applyI18n } from '../i18n-dom';
import { insertBefore } from './types';

/** Keep translations on text spans so language changes preserve the decorative drawing. */
const deviceKey = (device: Device, key: TextKey, title?: TextKey): string =>
  `<div class="key"${title ? ` data-i18n-title="${title}"` : ''}>${deviceLabel(device, '')}<span data-i18n="${key}"></span></div>`;


const escapeHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** One keycap of a bound key (#838); Space keeps its translated span, so the default legend is unchanged. */
const keycap = (code: string | null): string => code === null ? ''
  : code === 'Space' ? '<div class="key" data-i18n="menu.ctrl.space"></div>' : `<div class="key">${escapeHtml(keyLabel(code))}</div>`;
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
/** Pad jump box: the bound jump button and, if set, the second one. */
export function padJumpLegend(b: Readonly<Bindings>): string {
  return `<div class="key">${deviceLabel('gamepad', buttonLabel(b.pad.jump ?? 0))}</div>`
    + (b.pad.jump2 === null ? '' : `<div class="key">${escapeHtml(buttonLabel(b.pad.jump2))}</div>`);
}

const html = (b: Readonly<Bindings>): string => {
  const kb = genericLegend(b);
  return `<div id="ctrlhint" class="off">
  <div class="hintbox" id="hintL">
    <div class="ghoststick touchonly"><div class="ghostknob"></div></div>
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
</div>`;
};

export interface ControlHintHandle {
  el: HTMLElement;
  /**
   * Shows the hint for 3 s after a match start; `visible` is false for bot-vs-bot. With `release` (a new player's first
   * match, #2160) it stays, larger and on the player's own half, until `release()` turns true (the first ball touch).
   */
  flash(visible: boolean, release?: () => boolean): void;
  /** Shows the gamepad hint instead of the key/stick hint while a gamepad controls a side. */
  setGamepad(active: boolean): void;
  /** Tilt control (#132): "tilt"/"tap" instead of the ghost stick and jump arrow. */
  setTilt(active: boolean): void;
  /** Shows the legend of the one chosen device (solo, bot, online) with its bound keys; `null` returns to the generic legend. */
  setSelectedDevice(device: Device | null, bindings: Readonly<Bindings>): void;
  /** Touch variant of the jump (#131): with "stick" the hint also says stick up. */
  setTouchJump(mode: TouchJump): void;
  /** Fixed touch controls: ghost graphics sit at the real anchors even with auto-hide. */
  setTouchLayout(fixed: boolean): void;
}

export function mountControlHint(): ControlHintHandle {
  const el = insertBefore('help', 'ctrlhint', html(DEFAULT_BINDINGS));
  const kbBoxes = ['#hintL', '#hintR'].map(id => el.querySelector<HTMLElement>(`${id} .kbonly`)!);
  const padJump = el.querySelector<HTMLElement>('#hintR .padonly')!;
  applyI18n(el);
  /** One timer at a time: a new start drops the fade or the release check of the hint before it. */
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = (): void => { clearTimeout(timer); clearInterval(timer); timer = undefined; };
  return {
    el,
    setSelectedDevice(device, bindings) {
      const legend = keyLegend(device, bindings);
      kbBoxes[0].innerHTML = legend.left; kbBoxes[1].innerHTML = legend.right; padJump.innerHTML = padJumpLegend(bindings); applyI18n(el);
      el.classList.toggle('dev-touch', device === 'touch');
      el.classList.toggle('dev-kb', !!device && !!KEY_LEGEND[device]);
    },
    setGamepad(active) { el.classList.toggle('pad', active); },
    setTilt(active) { el.classList.toggle('tilt', active); },
    setTouchJump(mode) { el.classList.toggle('tj-stick', mode === 'stick'); },
    setTouchLayout(fixed) { el.classList.toggle('fixedctl', fixed); },
    flash(visible, release) {
      stop();
      el.style.display = visible ? '' : 'none'; el.classList.remove('off');
      el.classList.toggle('held', visible && !!release);
      if (!visible) return;
      if (!release) { timer = setTimeout(() => el.classList.add('off'), 3000); return; }
      timer = setInterval(() => { if (release()) { stop(); el.classList.add('off'); } }, 100);
    },
  };
}
