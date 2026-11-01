import type { TouchJump } from '../../storage/types';
import { insertBefore } from './types';

const HTML = `<div id="ctrlhint" class="off">
  <div class="hintbox" id="hintL">
    <div class="ghoststick touchonly"><div class="ghostknob"></div></div>
    <div class="keys kbonly"><div class="key">←</div><div class="key">→</div><div class="key" title="Linke Maustaste halten">🖱 halten</div></div>
    <div class="keys padonly"><div class="key">🎮 Stick / D-Pad</div></div>
    <div class="keys tiltonly"><div class="key">📐 Kippen</div></div>
    <span>Bewegen</span>
    <span class="tjs">Stick nach oben = Springen</span>
  </div>
  <div class="hintbox" id="hintR">
    <div class="ghostjump touchonly">⤒</div>
    <div class="keys kbonly"><div class="key">↑</div><div class="key">Leertaste</div><div class="key" title="Rechtsklick">🖱 rechts</div></div>
    <div class="keys padonly"><div class="key">🎮 A</div></div>
    <div class="keys tiltonly"><div class="key">👆 Tippen</div></div>
    <span>Springen</span>
  </div>
</div>`;

export interface ControlHintHandle {
  el: HTMLElement;
  /** Shows the hint for 3 s after a match start; `visible` is false for bot-vs-bot. */
  flash(visible: boolean): void;
  /** Zeigt Gamepad- statt Tasten-/Stick-Hinweis, solange ein Gamepad eine Seite steuert. */
  setGamepad(active: boolean): void;
  /** Neigungssteuerung (#132): „Kippen“/„Tippen“ statt Geister-Stick und Sprungpfeil. */
  setTilt(active: boolean): void;
  /** Touch-Variante des Sprungs (#131): bei „stick“ nennt der Hinweis zusätzlich Stick nach oben. */
  setTouchJump(mode: TouchJump): void;
}

export function mountControlHint(): ControlHintHandle {
  const el = insertBefore('help', 'ctrlhint', HTML);
  return {
    el,
    setGamepad(active) { el.classList.toggle('pad', active); },
    setTilt(active) { el.classList.toggle('tilt', active); },
    setTouchJump(mode) { el.classList.toggle('tj-stick', mode === 'stick'); },
    flash(visible) {
      el.style.display = visible ? '' : 'none'; el.classList.remove('off');
      if (visible) setTimeout(() => el.classList.add('off'), 3000);
    },
  };
}
