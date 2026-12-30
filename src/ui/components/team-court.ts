import '../../styles/components/team-court.css';
import { ON_SCREEN, type TeamPlace } from '../../config/team';
import { COLORS } from '../../data/colors';
import { t } from '../../i18n';
import type { TeamLooks } from '../../profile/team-look';
import type { ResultFigure } from '../../render/skins/item-image';
import { drawRobotPicture } from '../../render/robot-picture';
import { esc } from '../dom';
import { drawFigures } from './figure-canvases';
import { participantMarkHtml, personIcon } from './participant-mark';

/** What stands on one place of the court. */
export interface CourtSpot {
  /** `free`: a place that waits for a person. */
  kind: 'me' | 'person' | 'bot' | 'free';
  name: string;
  /** Second line of the plate, as HTML. */
  note: string;
  /** A tap on the place does something. */
  opens: boolean;
}
/** One value per place of the simulation. */
export type CourtSpots = readonly [CourtSpot, CourtSpot, CourtSpot, CourtSpot];
export interface TeamCourt {
  draw(spots: CourtSpots, drawn: { looks: TeamLooks; /** Level of the bots, which their robots show. */ level: number; colorEffects: boolean }): void;
}

const placeHtml = (place: TeamPlace): string => `<button type="button" class="tm-place" data-place="${place}"><span class="tm-fig"><canvas aria-hidden="true"></canvas></span><span class="tm-plate"></span></button>`;
const sideHtml = (side: 0 | 1): string => `<div class="tm-side" data-side="${side}"><span class="tm-label" data-i18n="team.${side ? 'right' : 'left'}"></span>
    ${ON_SCREEN.filter(p => (p & 1) === side).map(placeHtml).join('')}</div>`;
/** The court of two against two (#3000) with its four places; the local set-up and the room of two devices show the same one. */
export const teamCourtHtml = (): string => `<div class="tm-court">${sideHtml(0)}<i class="tm-net" aria-hidden="true"></i>${sideHtml(1)}</div>`;

/** Gives a place the element it needs: a button where a tap does something, else plain. */
function asTag(place: HTMLElement, opens: boolean): HTMLElement {
  if ((place.tagName === 'BUTTON') === opens) return place;
  const next = document.createElement(opens ? 'button' : 'div');
  if (opens) (next as HTMLButtonElement).type = 'button';
  next.className = 'tm-place'; next.dataset.place = place.dataset.place;
  next.append(...place.childNodes); place.replaceWith(next);
  return next;
}

/** `onPick` gets the tapped place and its button. `dialog`: the tap opens one. */
export function mountTeamCourt(court: HTMLElement, onPick: (place: TeamPlace, button: HTMLElement) => void, dialog = false): TeamCourt {
  let watching: ResizeObserver[] = [];
  court.addEventListener('click', e => {
    const button = (e.target as Element).closest<HTMLElement>('button.tm-place');
    if (button) onPick(Number(button.dataset.place) as TeamPlace, button);
  });
  const at = (p: TeamPlace): HTMLElement => court.querySelector<HTMLElement>(`[data-place="${p}"]`)!;
  const mark = (k: CourtSpot['kind']): string => k === 'free' ? '' : k === 'bot' ? participantMarkHtml({ kind: 'bot' }) : personIcon();
  function plates(spots: CourtSpots): void {
    const held = court.contains(document.activeElement) ? document.activeElement : null;
    for (const p of ON_SCREEN) {
      const s = spots[p], place = asTag(at(p), s.opens);
      for (const k of ['me', 'bot', 'free'] as const) place.classList.toggle(k, s.kind === k);
      // The name has a line of its own, so "(You)" never takes room from it.
      const note = (s.kind === 'me' ? `<i>(${esc(t('menu.you'))})</i>` : '') + s.note;
      place.querySelector('.tm-plate')!.innerHTML = `<b>${mark(s.kind)}<span>${esc(s.name)}</span></b>${note && `<small>${note}</small>`}`;
      if (!s.opens) continue;
      place.setAttribute('aria-label', t('team.change', { place: t(p & 1 ? 'team.right' : 'team.left'), name: s.name }));
      if (dialog && !place.hasAttribute('aria-haspopup')) { place.setAttribute('aria-haspopup', 'dialog'); place.setAttribute('aria-expanded', 'false'); }
    }
    // The tapped place became the own one and takes no tap any more: the focus stays on the court.
    if (held && !held.isConnected) court.querySelector<HTMLElement>('button.tm-place')?.focus({ preventScroll: true });
  }
  return {
    draw(spots, { looks, level, colorEffects }) {
      plates(spots);
      for (const o of watching) o.disconnect();
      const canvases = ON_SCREEN.map(p => at(p).querySelector('canvas')!), wobbles = ON_SCREEN.flatMap((p, i) => spots[p].kind === 'bot' ? [] : [i]);
      const figures = wobbles.map((i): ResultFigure => {
        const p = ON_SCREEN[i]!, look = looks[p];
        return { skin: look.skin, fill: COLORS[look.color][0], face: 'neutral', side: (p & 1) as 0 | 1, colorEffects };
      });
      const robots = new ResizeObserver(entries => {
        for (const { target } of entries) {
          const canvas = target as HTMLCanvasElement, height = Math.round(canvas.offsetHeight * Math.min(2, window.devicePixelRatio || 1));
          if (height) drawRobotPicture(canvas, level, (ON_SCREEN[canvases.indexOf(canvas)]! & 1) as 0 | 1, height);
        }
      });
      canvases.forEach((c, i) => { if (!wobbles.includes(i)) robots.observe(c); });
      watching = [drawFigures(wobbles.map(i => canvases[i]!), figures), robots];
    },
  };
}
