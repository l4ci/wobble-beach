import '../../styles/screens/team-setup.css';
import type { TeamLooks } from '../../profile/team-look';
import type { Place } from '../../sim/types';
import { teamDevice } from '../../config/team';
import { t } from '../../i18n';
import { preferredInputs } from '../../profile/input-selection';
import { choiceStrip } from '../components/choice-strip';
import { chips, type ChipOption } from '../components/chips';
import { closeButton } from '../components/close-button';
import { deviceIcon } from '../components/device-icons';
import { gamepadOption } from '../components/device-options';
import { icon } from '../components/icon';
import { mountModalPopup } from '../components/modal-popup';
import { cardRow, settingCard } from '../components/setting-card';
import { mountTeamCourt, teamCourtHtml, type CourtSpot, type CourtSpots } from '../components/team-court';
import type { SessionView } from '../context';
import type { TeamPorts } from '../contracts/team';
import { hasFine, hasTilt, localInputCapabilities } from '../device';
import { esc, replay } from '../dom';
import { applyI18n } from '../i18n-dom';
import { DEV_LABEL } from '../labels';
import type { HomeReturn, ScreenRouter } from '../router';
import { diffKey } from '../text-keys';
import { TEAM_DEF } from './defs';
import { assign, controlsFor, dropLostPads, join, lineUpOf, looksOf, ownerOf, seatsOf, startLineUp, type LineUp, type Seat, type TeamControl } from './team-setup-model';
import { insertCard, setCardTitle, type ScreenHandle } from './types';

const HTML = `<div id="m-team" class="cv menu-style" hidden>
  <p class="tm-lead"></p>
  ${teamCourtHtml()}
  <div class="actions tm-foot">
    <div class="tm-level"><b id="tm-level-name" data-i18n="menu.setup.bot"></b><span id="tm-level"></span></div>
    <p class="tm-note" data-i18n="team.note"></p>
    <button type="button" class="btn primary" id="tm-go" data-i18n="menu.setup.kickoff"></button>
  </div>
  ${closeButton('tm-back', 'screens.common.close')}
  <div class="modal-pop tm-pop" id="tm-pop" role="dialog" aria-modal="true" aria-labelledby="tm-pop-title" hidden>
    <section class="board narrow">
      <div class="ptitle"><h1 id="tm-pop-title"></h1></div>
      <div class="board-body">${settingCard(cardRow({ text: 'screens.common.input', layout: 'below', control: '<span class="chips" id="tm-opts"></span>' }))}</div>
      <div class="actions board-foot"><button type="button" class="btn" id="tm-remove" data-i18n="screens.slot.removePlayer"></button></div>
      ${closeButton('tm-pop-close', 'screens.common.close')}
    </section>
  </div>
</div>`;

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
export function mountTeamSetup(root: HTMLElement, ctx: TeamScreenPorts): ScreenHandle & { open(from?: 'solo' | 'local'): void; showLineUp(l: LineUp): void } {
  const el = insertCard(root, TEAM_DEF.id, HTML), port = ctx.team!;
  const $ = <E extends HTMLElement = HTMLElement>(id: string): E => el.querySelector<E>(`#${id}`)!;
  const phone = (): boolean => !hasFine();
  const controls = (): TeamControl[] => controlsFor({ phone: phone(), tilt: hasTilt(), pads: port.pads() });
  const popup = mountModalPopup({ pop: $('tm-pop'), host: el, opener: el.querySelector<HTMLElement>('.tm-place')!, closeButton: $('tm-pop-close') });
  let level = ctx.session.level, seats: LineUp | null = null, picked: Place = 0, joinedBy = '', from: 'solo' | 'local' = 'local';
  const court = mountTeamCourt(el.querySelector('.tm-court')!, (place, button) => { picked = place; render(); popup.open(button); }, true);

  /** The player's usual control, when this screen has it. */
  function ownControl(): TeamControl {
    const free = controls(), usual = preferredInputs(ctx.session.inputPreferences, ctx.session.profile?.id ?? null, localInputCapabilities());
    for (const d of usual) { const c = free.find(o => teamDevice(o) === d); if (c) return c; }
    return free[0]!;
  }
  const current = (): LineUp => seats = dropLostPads(seats ?? startLineUp(ownControl()), controls());
  /** The names of the controls as in every device choice; several gamepads are numbered. */
  const controlName = (c: TeamControl): string => `${DEV_LABEL[teamDevice(c)]}${c.startsWith('pad') && port.pads().length > 1 ? ` ${c.slice(3)}` : ''}`;
  const guest = (person: number): string => t('menu.playerN', { n: person + 1 });
  const nameOf = (s: Seat | null): string => !s ? t('menu.setup.bot') : s.person === 0 ? port.own().name : guest(s.person);
  const looks = (l: LineUp): TeamLooks => looksOf(l, port.own(), { guest, bot: t('menu.setup.bot') });

  const spot = (s: Seat | null): CourtSpot => !s ? { kind: 'bot', name: nameOf(s), note: esc(t(diffKey(level))), opens: true }
    : { kind: s.person === 0 ? 'me' : 'person', name: nameOf(s), note: iconOf(s.control) + esc(controlName(s.control)), opens: true };
  /** The choice for one place, as for a player of a tournament: the controls, and Remove. On the place of a bot it adds a player. */
  function choice(l: LineUp): void {
    const now = l[picked];
    $('tm-pop-title').textContent = now ? nameOf(now) : t('menu.tsetup.addPlayer');
    const options = controls().map((c): ChipOption<TeamControl | null> => {
      const owner = ownerOf(l, c), other = owner && owner !== now;
      return { value: c, label: other ? `${controlName(c)} · ${nameOf(owner)}` : controlName(c), icon: deviceIcon(teamDevice(c)) };
    });
    // Without a gamepad the choice says how to get one.
    if (!port.pads().length && localInputCapabilities().hasGamepadApi) options.push({ ...gamepadOption(0, false), value: null });
    chips($('tm-opts'), options, now?.control, c => { if (c) pick(c); });
    // The last person stays: a match of four bots is not what this screen is for.
    $('tm-remove').parentElement!.hidden = !now || l.filter(Boolean).length === 1;
  }
  function pick(to: TeamControl | 'bot'): void { popup.close(); change(assign(current(), picked, to)); }
  function render(): void {
    applyI18n(el);
    if (el.hidden) return;
    setCardTitle(t('menu.mode.2v2'));
    const l = current();
    el.querySelector('.tm-lead')!.textContent = t(phone() && !port.pads().length ? 'team.leadPhone' : 'team.lead');
    el.querySelector<HTMLElement>('.tm-level')!.hidden = l.every(Boolean);
    choiceStrip($('tm-level'), [0, 1, 2].map(value => ({ value, label: t(diffKey(value)) })), level, v => { level = v; render(); }, 'tm-level-name');
    choice(l);
    court.draw(l.map(spot) as unknown as CourtSpots, { looks: looks(l), level, colorEffects: ctx.colorEffects?.() ?? true });
  }
  const change = (l: LineUp): boolean => { if (l === seats) return false; seats = l; render(); return true; };
  const showing = (): boolean => ctx.router.visible() === TEAM_DEF.id && !el.hidden && $('tm-pop').hidden;
  /** A jump press of a control nobody has: its person joins. */
  const joins = (c: TeamControl): boolean => showing() && controls().includes(c) && change(join(current(), c));

  $('tm-remove').addEventListener('click', () => { pick('bot'); });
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
  $('tm-go').addEventListener('click', () => { const l = current(); port.start({ bots: lineUpOf(l), seats: seatsOf(l), looks: looks(l), level, from }); });
  $('tm-back').addEventListener('click', () => { ctx.home.to('m-sub'); });
  return {
    el, def: TEAM_DEF, render,
    /** Solo starts with one person and three bots, whatever stood here before. Without `from` (back from a match) all stays. */
    open(tab) { if (tab) from = tab; if (tab === 'solo') seats = null; ctx.router.show(TEAM_DEF.id); render(); replay(el); },
    /** Replaces who plays where; the library shows its states with it. */
    showLineUp(l) { change(l); },
  };
}
