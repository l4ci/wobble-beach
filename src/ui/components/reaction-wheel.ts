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
  /** One touch player: the slots sit in a grid above the centre, the opener (reactions.css); otherwise radial around it. */
  grid: boolean;
}

export interface ReactionWheel {
  el: HTMLElement;
  render(v: WheelView): void;
  /** Slot under a client point while the wheel is open, or null. */
  slotAt(x: number, y: number): number | null;
}

/** Client-pixel centre of an element: where a touch-opened picker anchors to its opener. */
export function centreOf(el: Element): { x: number; y: number } {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** Menu of the six reactions: radial around the blob, or a grid above the touch button. Drawn from the app's view each frame; writes the DOM only when a value changes. */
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
      const key = v.open ? `${v.slot}|${waitS}|${Math.round(v.x)}|${Math.round(v.y)}|${v.touch}|${v.grid}` : 'closed';
      if (key === last) return;
      last = key;
      el.hidden = !v.open;
      if (!v.open) return;
      el.style.left = `${Math.round(v.x)}px`; el.style.top = `${Math.round(v.y)}px`;
      el.classList.toggle('touch', v.touch);
      el.classList.toggle('grid', v.grid);
      el.classList.toggle('locked', waitS > 0);
      slots.forEach((b, k) => { b.classList.toggle('on', k === v.slot); b.setAttribute('aria-disabled', String(waitS > 0)); });
      wait.textContent = waitS > 0 ? t('reaction.wait', { n: waitS }) : '';
    },
    slotAt(x, y) {
      if (el.hidden) return null;
      const k = slots.findIndex(b => { const r = b.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; });
      return k < 0 ? null : k;
    },
  };
}
