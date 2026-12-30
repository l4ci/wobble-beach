import '../../styles/screens/team-room.css';
import type { OnlineView } from '../../config/online-view';
import { defaultSkinRef } from '../../config/skin';
import type { TeamPlace } from '../../config/team';
import { COLORS, DEFAULT_COLOR, fallbackColor, type ColorName } from '../../data/colors';
import { t } from '../../i18n';
import { botLook, PLACE_COLORS, type TeamLook, type TeamLooks } from '../../profile/team-look';
import { choiceStrip } from '../components/choice-strip';
import { closeButton } from '../components/close-button';
import { mountModalPopup } from '../components/modal-popup';
import { mountQrCode } from '../components/qr-code';
import { mountTeamCourt, teamCourtHtml, type CourtSpot, type CourtSpots } from '../components/team-court';
import type { OnlineActions } from '../contracts/online';
import { esc } from '../dom';
import { applyI18n } from '../i18n-dom';
import { diffKey } from '../text-keys';
import type { StatusModel } from './online-status';

/** The slice of `UiContext` the room reads; the status board passes its own. */
export interface TeamRoomPorts {
  actions: { online: Pick<OnlineActions, 'lineUp'> };
  colorEffects?(): boolean;
}

type Places<T> = [T, T, T, T];
const isColor = (c: string): c is ColorName => Object.hasOwn(COLORS, c);
/** The court of the room, as the host said it last: a wish of this player shows only once the host has granted it. Null while there is no room to show. */
export function roomCourt(v: OnlineView): { spots: CourtSpots; looks: TeamLooks; level: number; host: boolean } | null {
  const { conn, cosmetics } = v, line = v.rules.team?.online, host = conn.role === 'host', here = conn.phase === 'found';
  if (!line || !(here || host && conn.phase === 'waiting')) return null;
  const mine = host ? 0 : 1, bot = t('menu.setup.bot');
  const first = isColor(cosmetics[0].color) ? cosmetics[0].color : DEFAULT_COLOR, second = cosmetics[1].color;
  // The colours of the match: when both wear the same one, the guest gets another.
  const worn: ColorName[] = here ? [first, isColor(second) && second !== first ? second : (fallbackColor([first]) as ColorName)] : [first];
  const taken = [...worn], spots = {} as Places<CourtSpot>, looks = {} as Places<TeamLook>;
  const person = (seat: 0 | 1): TeamLook => ({ name: cosmetics[seat].name, color: worn[seat]!, skin: { ...defaultSkinRef(), ...cosmetics[seat].skin } as TeamLook['skin'] });
  for (const p of [0, 1, 2, 3] as const) {
    const seat = line.seats.indexOf(p) as 0 | 1 | -1;
    if (seat === -1) {
      looks[p] = botLook(p, bot, taken); taken.push(looks[p].color);
      spots[p] = { kind: 'bot', name: bot, note: esc(t(diffKey(line.level))), opens: true };
    } else if (seat !== mine && !here) {
      looks[p] = { name: t('cup.free'), color: PLACE_COLORS[p]!, skin: defaultSkinRef() };
      spots[p] = { kind: 'free', name: looks[p].name, note: '', opens: true };
    } else {
      looks[p] = person(seat);
      spots[p] = { kind: seat === mine ? 'me' : 'person', name: looks[p].name, note: '', opens: false };
    }
  }
  return { spots, looks, level: line.level, host };
}

/** What the status board says for a room of two against two, over its usual words. */
export function roomStatus(v: OnlineView): Partial<StatusModel> {
  const { conn } = v, host = conn.role === 'host';
  if (conn.phase === 'waiting' && host) return conn.code ? { title: t('team.online.waiting') } : {};
  if (conn.phase === 'found') {
    const said = { code: null, players: [], rules: [], detail: '' };
    return host ? { ...said, title: t('team.online.here', { name: v.cosmetics[1].name }) } : { ...said, title: t('online.status.waitStart', { name: v.cosmetics[0].name }) };
  }
  if (conn.phase !== 'failed' || conn.error === 'version') return {};
  // The host opens the room again, with the places and the level from before; a quick match would be another game.
  return { ...(conn.error === 'closed' ? { title: t('team.online.gone') } : {}), ...(host ? { canRetry: true, canQuickInstead: false } : {}) };
}

export interface TeamRoom {
  /** Draws the room, or clears it with null; returns what the board says instead of its usual words. */
  draw(v: OnlineView | null): Partial<StatusModel> | null;
}

const HTML = `<p class="tm-lead" data-i18n="team.online.lead"></p>
  ${teamCourtHtml()}
  <div class="tr-foot"><div class="tm-level"><b id="tr-level-name" data-i18n="menu.setup.bot"></b><span id="tr-level"></span></div>
  <p class="tm-note" data-i18n="team.note"></p></div>`;
const QR_HTML = `<div class="modal-pop tr-pop" id="tr-pop" role="dialog" aria-modal="true" aria-labelledby="tr-pop-title" hidden>
  <section class="board narrow"><div class="ptitle"><h1 id="tr-pop-title" data-i18n="team.online.qr"></h1></div>
  <div class="board-body"><div class="qr" id="tr-qr" hidden></div></div>${closeButton('tr-pop-close', 'screens.common.close')}</section></div>`;

/** The room of two against two between two devices (#3000), a part of the status board `board`: the court with the four places and the level of the bots. */
export function mountTeamRoom(board: HTMLElement, ctx: TeamRoomPorts): TeamRoom {
  const $ = <E extends HTMLElement = HTMLElement>(id: string): E => board.querySelector<E>(`#${id}`)!;
  const root = $('os-team');
  root.innerHTML = HTML;
  board.insertAdjacentHTML('beforeend', QR_HTML);
  $('os-copy').insertAdjacentHTML('afterend', '<button type="button" class="btn" id="tr-qr-open" data-i18n="team.online.qr" aria-haspopup="dialog" aria-expanded="false"></button>');
  // On a phone held sideways the code has no room beside the court (online.css): it opens from a button.
  const popup = mountModalPopup({ pop: $('tr-pop'), host: board, opener: $('tr-qr-open'), closeButton: $('tr-pop-close') }), qr = mountQrCode($('tr-qr'));
  $('tr-qr-open').addEventListener('click', () => { void qr.set($<HTMLInputElement>('os-url-box').value || null); popup.open(); });
  const court = mountTeamCourt(root.querySelector('.tm-court')!, (place: TeamPlace) => ctx.actions.online.lineUp?.({ place }));
  let drawn = '';
  return {
    draw(v) {
      const c = v && roomCourt(v);
      root.hidden = !c; board.classList.toggle('team', !!c);
      if (!v) return null;
      if (!(c?.host && v.conn.phase === 'waiting')) popup.close(false);
      if (c) {
        root.querySelector<HTMLElement>('.tm-level')!.hidden = !c.host;
        const colorEffects = ctx.colorEffects?.() ?? true, now = JSON.stringify([c, colorEffects, t('team.note')]);
        if (now !== drawn) {   // the board renders with every step of the connection: the figures only when they changed
          drawn = now;
          applyI18n(board);
          choiceStrip($('tr-level'), [0, 1, 2].map(value => ({ value, label: t(diffKey(value)) })), c.level, level => ctx.actions.online.lineUp?.({ level }), 'tr-level-name');
          court.draw(c.spots, { looks: c.looks, level: c.level, colorEffects });
        }
      }
      return roomStatus(v);
    },
  };
}
