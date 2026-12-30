import '../../styles/screens/team-setup.css';
import { COLORS } from '../../data/colors';
import { drawRobotPicture } from '../../render/robot-picture';
import type { ResultFigure } from '../../render/skins/item-image';
import type { TeamLooks } from '../../profile/team-look';
import type { Place } from '../../sim/types';
import { teamDevice } from '../../config/team';
import { t } from '../../i18n';
import { preferredInputs } from '../../profile/input-selection';
import { choiceStrip } from '../components/choice-strip';
import { closeButton } from '../components/close-button';
import { deviceIcon } from '../components/device-icons';
import { drawFigures } from '../components/figure-canvases';
import { icon } from '../components/icon';
import { mountModalPopup } from '../components/modal-popup';
import type { SessionView } from '../context';
import type { TeamPorts } from '../contracts/team';
import { hasFine, hasTilt, localInputCapabilities } from '../device';
import { esc, replay } from '../dom';
import { applyI18n } from '../i18n-dom';
import type { HomeReturn, ScreenRouter } from '../router';
import { diffKey } from '../text-keys';
import { TEAM_DEF } from './defs';
import { assign, controlsFor, dropLostPads, join, lineUpOf, looksOf, ON_SCREEN, ownerOf, seatsOf, startLineUp, type LineUp, type Seat, type TeamControl } from './team-setup-model';
import { insertCard, setCardTitle, type ScreenHandle } from './types';

const placeHtml = (place: Place): string => `<button type="button" class="tm-place" data-place="${place}" aria-haspopup="dialog" aria-expanded="false">
      <span class="tm-fig"><canvas aria-hidden="true"></canvas></span><span class="tm-plate"></span></button>`;
const sideHtml = (side: 0 | 1): string => `<div class="tm-side" data-side="${side}"><span class="tm-label" data-i18n="team.${side ? 'right' : 'left'}"></span>
    ${ON_SCREEN.filter(p => (p & 1) === side).map(placeHtml).join('')}</div>`;

const HTML = `<div id="m-team" class="cv menu-style" hidden>
  <p class="tm-lead"></p>
  <div class="tm-court">${sideHtml(0)}<i class="tm-net" aria-hidden="true"></i>${sideHtml(1)}</div>
  <div class="actions tm-foot">
    <div class="tm-level"><b id="tm-level-name" data-i18n="team.bots"></b><span id="tm-level"></span></div>
    <p class="tm-note" data-i18n="team.note"></p>
    <button type="button" class="btn primary" id="tm-go" data-i18n="menu.setup.kickoff"></button>
  </div>
  ${closeButton('tm-back', 'screens.common.close')}
  <div class="modal-pop tm-pop" id="tm-pop" role="dialog" aria-modal="true" aria-labelledby="tm-pop-title" hidden>
    <section class="board narrow">
      <div class="ptitle"><h1 id="tm-pop-title" data-i18n="team.who"></h1></div>
      <div class="board-body"><div class="tm-opts" id="tm-opts"></div></div>
      ${closeButton('tm-pop-close', 'screens.common.close')}
    </section>
  </div>
</div>`;

const isPad = (c: TeamControl): boolean => c.startsWith('pad');
const iconOf = (c: TeamControl): string => { const i = deviceIcon(teamDevice(c))!; return `<span class="inline-icon">${icon(i.id, i.registry)}</span>`; };

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface TeamScreenPorts {
  router: Pick<ScreenRouter, 'show' | 'visible'>;
  home: Pick<HomeReturn, 'to'>;
  session: Pick<SessionView, 'level' | 'inputPreferences' | 'profile' | 'bindings'>;
  team?: TeamPorts;
  colorEffects?(): boolean;
}

/** Two against two on one device (#3000): four wobbles stand on the court, and a tap on a place changes who plays there. */
export function mountTeamSetup(root: HTMLElement, ctx: TeamScreenPorts): ScreenHandle & { open(): void; showLineUp(l: LineUp): void } {
  const el = insertCard(root, TEAM_DEF.id, HTML), port = ctx.team!;
  const $ = <E extends HTMLElement = HTMLElement>(id: string): E => el.querySelector<E>(`#${id}`)!;
  const phone = (): boolean => !hasFine();
  const controls = (): TeamControl[] => controlsFor({ phone: phone(), tilt: hasTilt(), pads: port.pads() });
  const popup = mountModalPopup({ pop: $('tm-pop'), host: el, opener: el.querySelector<HTMLElement>('.tm-place')!, closeButton: $('tm-pop-close') });
  let level = ctx.session.level, seats: LineUp | null = null, picked: Place = 0, drawn: ResizeObserver[] = [], joinedBy = '';

  /** The player's usual control, when this screen has it. */
  function ownControl(): TeamControl {
    const free = controls(), usual = preferredInputs(ctx.session.inputPreferences, ctx.session.profile?.id ?? null, localInputCapabilities());
    for (const d of usual) { const c = free.find(o => teamDevice(o) === d); if (c) return c; }
    return free[0]!;
  }
  const current = (): LineUp => seats = dropLostPads(seats ?? startLineUp(ownControl()), controls());
  const controlName = (c: TeamControl): string => isPad(c) ? `${t('screens.device.gamepad')}${port.pads().length > 1 ? ` ${c.slice(3)}` : ''}`
    : c === 'touch' || c === 'tilt' ? t(`screens.device.${c}`) : c === 'wasd' ? 'WASD' : '← ↑ →';
  const guest = (person: number): string => t('menu.playerN', { n: person + 1 });
  const nameOf = (s: Seat | null): string => !s ? t('menu.setup.bot') : s.person === 0 ? port.own().name : guest(s.person);
  const looks = (l: LineUp): TeamLooks => looksOf(l, port.own(), { guest, bot: t('menu.setup.bot') });

  function plate(s: Seat | null): string {
    if (!s) return `<b><span>${esc(t('menu.setup.bot'))}</span></b><small>${esc(t(diffKey(level)))}</small>`;
    return `<b><span>${esc(nameOf(s))}</span>${s.person === 0 ? `<i>(${esc(t('menu.you'))})</i>` : ''}</b><small>${iconOf(s.control)}${esc(controlName(s.control))}</small>`;
  }
  function draw(l: LineUp): void {
    for (const o of drawn) o.disconnect();
    const canvases = ON_SCREEN.map(p => el.querySelector<HTMLCanvasElement>(`[data-place="${p}"] canvas`)!), people = ON_SCREEN.flatMap((p, i) => l[p] ? [i] : []), all = looks(l);
    const figures = people.map((i): ResultFigure => {
      const p = ON_SCREEN[i]!, look = all[p];
      return { skin: look.skin, fill: COLORS[look.color][0], face: 'neutral', side: (p & 1) as 0 | 1, colorEffects: ctx.colorEffects?.() ?? true };
    });
    const robots = new ResizeObserver(entries => {
      for (const { target } of entries) {
        const canvas = target as HTMLCanvasElement, height = Math.round(canvas.offsetHeight * Math.min(2, window.devicePixelRatio || 1));
        if (height) drawRobotPicture(canvas, level, (ON_SCREEN[canvases.indexOf(canvas)]! & 1) as 0 | 1, height);
      }
    });
    canvases.forEach((c, i) => { if (!people.includes(i)) robots.observe(c); });
    drawn = [drawFigures(people.map(i => canvases[i]!), figures), robots];
  }
  function options(l: LineUp): void {
    const now = l[picked], alone = l.filter(Boolean).length === 1;
    const option = (value: TeamControl | 'bot', on: boolean, picture: string, label: string, sub: string, off = false): string =>
      `<button type="button" class="tm-opt${on ? ' on' : ''}" data-set="${value}" aria-pressed="${on}"${off ? ' disabled' : ''}>${picture}<span><b>${esc(label)}</b><small>${esc(sub)}</small></span></button>`;
    // The last person stays: a match of four bots is not what this screen is for.
    $('tm-opts').innerHTML = option('bot', !now, '<canvas class="tm-bot" aria-hidden="true"></canvas>', t('menu.setup.bot'), t(diffKey(level)), !!now && alone)
      + controls().map(c => { const owner = ownerOf(l, c); return option(c, now?.control === c, iconOf(c), controlName(c), owner ? nameOf(owner) : t('team.newPlayer')); }).join('');
    drawRobotPicture($('tm-opts').querySelector('canvas')!, level, 0, 80);
  }
  function render(): void {
    applyI18n(el);
    if (el.hidden) return;
    setCardTitle(t('team.title'));
    const l = current();
    el.querySelector('.tm-lead')!.textContent = t(phone() && !port.pads().length ? 'team.leadPhone' : 'team.lead');
    for (const p of ON_SCREEN) {
      const b = el.querySelector<HTMLElement>(`[data-place="${p}"]`)!, s = l[p];
      b.classList.toggle('bot', !s); b.classList.toggle('me', s?.person === 0);
      b.querySelector('.tm-plate')!.innerHTML = plate(s);
      b.setAttribute('aria-label', t('team.change', { place: t(p & 1 ? 'team.right' : 'team.left'), name: nameOf(s) }));
    }
    el.querySelector<HTMLElement>('.tm-level')!.hidden = l.every(Boolean);
    choiceStrip($('tm-level'), [0, 1, 2].map(value => ({ value, label: t(diffKey(value)) })), level, v => { level = v; render(); }, 'tm-level-name');
    options(l); draw(l);
  }
  const change = (l: LineUp): boolean => { if (l === seats) return false; seats = l; render(); return true; };
  const showing = (): boolean => ctx.router.visible() === TEAM_DEF.id && !el.hidden && $('tm-pop').hidden;
  /** A jump press of a control nobody has: its person joins. */
  const joins = (c: TeamControl): boolean => showing() && controls().includes(c) && change(join(current(), c));

  for (const b of el.querySelectorAll<HTMLElement>('.tm-place')) b.addEventListener('click', () => { picked = Number(b.dataset.place) as Place; render(); popup.open(b); });
  $('tm-opts').addEventListener('click', e => {
    const to = (e.target as Element).closest<HTMLButtonElement>('[data-set]')?.dataset.set as TeamControl | 'bot' | undefined;
    if (to) { popup.close(); change(assign(current(), picked, to)); }
  });
  // Before the menu's own keys: the arrow keys also move the focus.
  document.addEventListener('keydown', e => {
    if ((e.target as Element | null)?.closest?.('input,select,textarea')) return;
    const set = (['arrows', 'wasd'] as const).find(k => ctx.session.bindings[k].jump === e.code);
    if (!set || !(e.repeat ? joinedBy === e.code && showing() : joins(set))) return;
    joinedBy = e.code; e.preventDefault(); e.stopPropagation();
  }, true);
  addEventListener('keyup', e => { if (e.code === joinedBy) joinedBy = ''; });
  port.padJump(n => n >= 1 && n <= 4 && joins(`pad${n as 1 | 2 | 3 | 4}`));
  port.padsChanged(() => { if (!el.hidden) render(); });
  $('tm-go').addEventListener('click', () => { const l = current(); port.start({ bots: lineUpOf(l), seats: seatsOf(l), looks: looks(l), level }); });
  $('tm-back').addEventListener('click', () => { ctx.home.to('m-sub'); });
  return {
    el, def: TEAM_DEF, render,
    open() { ctx.router.show(TEAM_DEF.id); render(); replay(el); },
    /** Replaces who plays where; the library shows its states with it. */
    showLineUp(l) { change(l); },
  };
}
