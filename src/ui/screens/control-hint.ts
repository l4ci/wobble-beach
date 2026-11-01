import { insertBefore } from './types';

const HTML = `<div id="ctrlhint" class="off">
  <div class="hintbox" id="hintL">
    <div class="ghoststick touchonly"><div class="ghostknob"></div></div>
    <div class="keys kbonly"><div class="key">←</div><div class="key">→</div><div class="key" title="Linke Maustaste halten">🖱 halten</div></div>
    <span>Bewegen</span>
  </div>
  <div class="hintbox" id="hintR">
    <div class="ghostjump touchonly">⤒</div>
    <div class="keys kbonly"><div class="key">↑</div><div class="key">Leertaste</div><div class="key" title="Rechtsklick">🖱 rechts</div></div>
    <span>Springen</span>
  </div>
</div>`;

export interface ControlHintHandle {
  el: HTMLElement;
  /** Shows the hint for 3 s after a match start; `visible` is false for bot-vs-bot. */
  flash(visible: boolean): void;
}

export function mountControlHint(): ControlHintHandle {
  const el = insertBefore('help', 'ctrlhint', HTML);
  return {
    el,
    flash(visible) {
      el.style.display = visible ? '' : 'none'; el.classList.remove('off');
      if (visible) setTimeout(() => el.classList.add('off'), 3000);
    },
  };
}
