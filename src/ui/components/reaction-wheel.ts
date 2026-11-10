import { REACTIONS } from '../../config/reactions';
import { t } from '../../i18n';

/** Wheel radius (CSS px) from the centre to a slot centre. */
const RADIUS = 62;

export interface WheelView {
  open: boolean;
  /** Aimed slot, or null. */
  slot: number | null;
  /** Remaining lockout in ms; above 0 every slot shows disabled. */
  waitMs: number;
  /** Centre in client pixels. */
  x: number; y: number;
  /** Opened by the touch button: the slots take taps. */
  touch: boolean;
}

export interface ReactionWheel { el: HTMLElement; render(v: WheelView): void }

/** Radial menu of the six reactions. Drawn from the app's view each frame; writes the DOM only when a value changes. */
export function mountReactionWheel(root: HTMLElement, onPick: (slot: number) => void): ReactionWheel {
  const el = document.createElement('div');
  el.className = 'reaction-wheel'; el.hidden = true; el.setAttribute('role', 'menu'); el.setAttribute('aria-label', t('reaction.wheel'));
  const slots = REACTIONS.map((r, k) => {
    const b = document.createElement('button');
    const a = (90 - 60 * k) * Math.PI / 180;
    b.type = 'button'; b.className = 'reaction-slot'; b.textContent = r.emoji; b.dataset.slot = String(k); b.setAttribute('role', 'menuitem');
    b.style.left = `${Math.round(Math.cos(a) * RADIUS)}px`; b.style.top = `${Math.round(-Math.sin(a) * RADIUS)}px`;
    b.addEventListener('click', () => { if (b.getAttribute('aria-disabled') !== 'true') onPick(k); });
    el.append(b);
    return b;
  });
  const wait = document.createElement('div');
  wait.className = 'reaction-wait'; wait.setAttribute('aria-live', 'polite');
  el.append(wait);
  root.append(el);
  let last = '';
  return {
    el,
    render(v) {
      const waitS = Math.ceil(v.waitMs / 1000);
      const key = v.open ? `${v.slot}|${waitS}|${Math.round(v.x)}|${Math.round(v.y)}|${v.touch}` : 'closed';
      if (key === last) return;
      last = key;
      el.hidden = !v.open;
      if (!v.open) return;
      el.style.left = `${Math.round(v.x)}px`; el.style.top = `${Math.round(v.y)}px`;
      el.classList.toggle('touch', v.touch);
      el.classList.toggle('locked', waitS > 0);
      slots.forEach((b, k) => { b.classList.toggle('on', k === v.slot); b.setAttribute('aria-disabled', String(waitS > 0)); });
      wait.textContent = waitS > 0 ? t('reaction.wait', { n: waitS }) : '';
    },
  };
}
