import { deviceLabel } from '../components/device-icons';
import type { TextKey } from '../../i18n';
import type { Device, TouchJump } from '../../config/types';
import { applyI18n } from '../i18n-dom';
import { insertBefore } from './types';

/** Keep translations on text spans so language changes preserve the decorative drawing. */
const deviceKey = (device: Device, key: TextKey, title?: TextKey): string =>
  `<div class="key"${title ? ` data-i18n-title="${title}"` : ''}>${deviceLabel(device, '')}<span data-i18n="${key}"></span></div>`;

const HTML = `<div id="ctrlhint" class="off">
  <div class="hintbox" id="hintL">
    <div class="ghoststick touchonly"><div class="ghostknob"></div></div>
    <div class="keys kbonly"><div class="key">←</div><div class="key">→</div>${deviceKey('mouse', 'menu.ctrl.hold', 'menu.ctrl.holdLeftTitle')}</div>
    <div class="keys padonly">${deviceKey('gamepad', 'menu.ctrl.stickPad')}</div>
    <div class="keys tiltonly">${deviceKey('tilt', 'menu.ctrl.tiltMove')}</div>
    <span data-i18n="menu.ctrl.move"></span>
    <span class="tjs" data-i18n="menu.ctrl.stickUp"></span>
  </div>
  <div class="hintbox" id="hintR">
    <div class="ghostjump touchonly">⤒</div>
    <div class="keys kbonly"><div class="key">↑</div><div class="key" data-i18n="menu.ctrl.space"></div>${deviceKey('mouse', 'menu.ctrl.leftClick', 'menu.ctrl.leftClickTitle')}</div>
    <div class="keys padonly"><div class="key">${deviceLabel('gamepad', 'A')}</div></div>
    <div class="keys tiltonly">${deviceKey('touch', 'menu.ctrl.tap')}</div>
    <span data-i18n="menu.ctrl.jump"></span>
  </div>
</div>`;

/** Keyboard/mouse legends per chosen device (left box = move, right box = jump); `null` keeps the generic markup. */
const KEY_LEGEND: Partial<Record<Device, { left: string; right: string }>> = {
  wasd: { left: '<div class="key">A</div><div class="key">D</div>', right: '<div class="key">W</div><div class="key" data-i18n="menu.ctrl.space"></div>' },
  arrows: { left: '<div class="key">←</div><div class="key">→</div>', right: '<div class="key">↑</div>' },
  mouse: { left: deviceKey('mouse', 'menu.ctrl.hold', 'menu.ctrl.holdLeftTitle'), right: deviceKey('mouse', 'menu.ctrl.leftClick', 'menu.ctrl.leftClickTitle') },
};

export interface KeyLegend { left: string; right: string }
/** Legend for the chosen device; any device without a keyboard/mouse legend (or none) gets the generic markup back. */
export function keyLegend(device: Device | null, generic: KeyLegend): KeyLegend {
  return (device && KEY_LEGEND[device]) || generic;
}

export interface ControlHintHandle {
  el: HTMLElement;
  /** Shows the hint for 3 s after a match start; `visible` is false for bot-vs-bot. */
  flash(visible: boolean): void;
  /** Zeigt Gamepad- statt Tasten-/Stick-Hinweis, solange ein Gamepad eine Seite steuert. */
  setGamepad(active: boolean): void;
  /** Neigungssteuerung (#132): „Kippen“/„Tippen“ statt Geister-Stick und Sprungpfeil. */
  setTilt(active: boolean): void;
  /** Shows the legend of the one chosen device (solo, bot, online); `null` returns to the generic legend. */
  setSelectedDevice(device: Device | null): void;
  /** Touch-Variante des Sprungs (#131): bei „stick“ nennt der Hinweis zusätzlich Stick nach oben. */
  setTouchJump(mode: TouchJump): void;
  /** Feste Touch-Steuerung: Geister-Grafiken sitzen auch mit Auto-Ausblenden an den echten Ankern. */
  setTouchLayout(fixed: boolean): void;
}

export function mountControlHint(): ControlHintHandle {
  const el = insertBefore('help', 'ctrlhint', HTML);
  const kbBoxes = ['#hintL', '#hintR'].map(id => el.querySelector<HTMLElement>(`${id} .kbonly`)!);
  const generic: KeyLegend = { left: kbBoxes[0].innerHTML, right: kbBoxes[1].innerHTML }; // untranslated: applyI18n fills it
  applyI18n(el);
  return {
    el,
    setSelectedDevice(device) {
      const legend = keyLegend(device, generic);
      kbBoxes[0].innerHTML = legend.left; kbBoxes[1].innerHTML = legend.right; applyI18n(el);
      el.classList.toggle('dev-touch', device === 'touch');
      el.classList.toggle('dev-kb', !!device && !!KEY_LEGEND[device]);
    },
    setGamepad(active) { el.classList.toggle('pad', active); },
    setTilt(active) { el.classList.toggle('tilt', active); },
    setTouchJump(mode) { el.classList.toggle('tj-stick', mode === 'stick'); },
    setTouchLayout(fixed) { el.classList.toggle('fixedctl', fixed); },
    flash(visible) {
      el.style.display = visible ? '' : 'none'; el.classList.remove('off');
      if (visible) setTimeout(() => el.classList.add('off'), 3000);
    },
  };
}
