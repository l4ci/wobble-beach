import '../../styles/screens/cup.css';
import { TOUR_PLACES, type TourInviteReason, type TourPlaces, type WatchLook } from '@wobble/shared/protocol';
import { CUSTOM_DEFAULT } from '../../config/rules';
import { formatSeconds } from '../../config/display-format';
import { COLORS, DEFAULT_COLOR, type ColorName } from '../../data/colors';
import { normSkinRef } from '../../data/items';
import { t, type TextKey } from '../../i18n';
import { podium } from '../../tournament/tree';
import type { Match } from '../../tournament/model';
import type { ResultFigure } from '../../render/skins/item-image';
import { beachFigure, beachPart, beachPicture } from '../components/beach-picture';
import { emptyFigure, emptyState } from '../components/empty-state';
import { bracketHtml } from '../components/bracket';
import { mountOpenMatchNotice } from '../components/open-match-notice';
import { keepControlFocus } from '../components/chips';
import { choiceStrip } from '../components/choice-strip';
import { closeButton } from '../components/close-button';
import { createPodium } from '../components/podium';
import { mountRuleControls, ruleControlsHtml } from '../components/rule-controls';
import { cardRow, settingCard } from '../components/setting-card';
import { resetButtonHtml } from '../components/custom-rule-controls';
import { tourRuleLine, tourRulePills } from '../components/rule-pills';
import { toast } from '../components/toast';
import type { SessionQuery } from '../context';
import type { SessionView } from '../contracts/session';
import type { OpenMatchPorts } from '../contracts/open-match';
import type { TourInvitesUi } from '../contracts/tour-invites';
import type { CupRoom, CupSettings, CupUi, CupView } from '../contracts/online-tournament';
import { closestTarget, esc } from '../dom';
import { entryLink } from '../entry-link';
import { applyI18n } from '../i18n-dom';
import type { HomeReturn, ScreenRouter } from '../router';
import { canStart, cupMaxSets, cupMinutes, cupNote, cupRules, cupTable, cupTurn, type CupTurn } from './cup-model';
import { CUP_DEF } from './defs';
import { insertCard, setCardTitle, type ScreenHandle } from './types';

export { CUP_DEF } from './defs';

const HTML = `<div id="m-cup" class="cv menu-style" hidden>
  ${closeButton('cup-back', 'screens.common.close')}
  <div id="cup-new" hidden>
    ${settingCard(
      cardRow({ id: 'cup-access', hidden: true, text: 'cup.room', nameId: 'l-cup-open', layout: 'wraps', note: '<p class="row-note" id="cup-open-note"></p>', control: '<span id="cup-open"></span>' }),
      cardRow({ text: 'cup.places', nameId: 'l-cup-places', layout: 'wraps', note: '<p class="row-note" id="cup-length"></p>', control: '<span id="cup-places"></span>' }))}
    ${ruleControlsHtml('cup-', 'cupcu-')}
  </div>
  <p id="cup-link" class="cup-note" role="status" hidden data-i18n="cup.reconnect"></p>
  <div id="cup-return"></div>
  <div id="cup-top"></div>
  <div id="cup-podium"></div>
  <p class="rule-pills" id="cup-prize" role="status" hidden></p>
  <div id="cup-main"></div>
  <div class="actions" id="cup-foot"></div>
</div>`;

/** The address friends open to join the room. */
export const cupLink = (loc: Pick<Location, 'origin' | 'pathname'>, token: string): string => `${entryLink(loc)}#/t/${token}`;

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface CupPorts {
  cup?: CupUi;
  invites?: TourInvitesUi;
  openMatch?: OpenMatchPorts;
  router: Pick<ScreenRouter, 'show'>;
  home: Pick<HomeReturn, 'to'>;
  query: Pick<SessionQuery, 'features'>;
  session: Pick<SessionView, 'profile'>;
}
type Act = 'open' | 'save' | 'cancel' | 'change' | 'share' | 'start' | 'leave' | 'kick' | 'ban' | 'ready' | 'ask' | 'stay' | 'menu' | 'new' | 'retry' | 'invite' | 'invited' | 'create' | 'reload';

const button = (act: Act, key: TextKey, className = '', params = {}, disabled = false): string =>
  `<button type="button" class="btn${className && ` ${className}`}" data-act="${act}"${disabled ? ' disabled' : ''}>${esc(t(key, params))}</button>`;
/** A side action of the foot: an icon button beside the main one, with its words as name and title (components/foot-bar.css). */
const side = (act: Act, key: TextKey, icon: string): string =>
  `<button type="button" class="btn" data-act="${act}" data-foot-icon="${icon}" title="${esc(t(key))}">${esc(t(key))}</button>`;
/** Where a countdown stands in a text; its digits change without the text around them. */
const TIME = '\u0001', withTime = (text: string): string => esc(text).replace(TIME, '<span class="cup-time"></span>');
const REASONS: Record<NonNullable<CupView['reason']>, TextKey> = {
  kicked: 'cup.kicked', banned: 'cup.banned', closed: 'cup.closed', 'not-found': 'cup.notFound', full: 'cup.full', started: 'cup.started', limit: 'cup.limit', moved: 'cup.moved',
  'bad-request': 'cup.offline', pass: 'cup.offline', left: 'cup.closed', offline: 'cup.offline',
};
const INVITE_ERRORS: Record<TourInviteReason, TextKey> = { offline: 'screens.challenge.offline', busy: 'screens.challenge.busy', 'rate-limited': 'cup.inviteLimit', unavailable: 'cup.inviteFailed' };
const NO_RETRY: readonly CupView['reason'][] = ['banned', 'closed', 'not-found', 'started', 'left'];

/** A tournament between devices (#2892): the rooms that wait for players, the form that opens one, the room, the bracket while it runs, and the end. */
export function mountCup(root: HTMLElement, ctx: CupPorts): ScreenHandle & { open(): void; /** The match the player tapped has no place left (#2895). */ noPlace(): void } {
  const el = insertCard(root, CUP_DEF.id, HTML), cup = ctx.cup!;
  const $ = (id: string): HTMLElement => el.querySelector<HTMLElement>(`#${id}`)!;
  const form = $('cup-new'), top = $('cup-top'), main = $('cup-main'), foot = $('cup-foot');
  const writeTop = beachPart(top), writeMain = beachPart(main), showPodium = createPodium($('cup-podium'));
  const draft: { open: boolean; places: TourPlaces; rules: CupSettings['rules'] } = { open: false, places: 8, rules: { custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 } };
  /** The way back into the own match after its page was closed (#2964); how it ended stands in the bracket. */
  const offered = () => { const v = ctx.openMatch?.online?.()?.view(); return v?.cup && v.state !== 'over' ? v : null; };
  const wayBack = mountOpenMatchNotice($('cup-return'), {
    view: () => null, now: () => 0, continue() {}, giveUp() {},
    online: () => { const ui = ctx.openMatch?.online?.(); return ui ? { view: offered, go: ui.go, dismiss: ui.dismiss } : null; },
  });
  /** The host changes the open room; the host's chosen player; the question before giving up. */
  let editing = false, inviting = false, picked: number | null = null, asking: CupView['phase'] | null = null, shownFoot = '', shownTurn = '', until: number | null = null;
  const drawRules = mountRuleControls('cup-', 'cupcu-', draft.rules, () => { render(); }, () => cupMaxSets(draft.places));

  const figure = (look: Pick<WatchLook, 'skin' | 'color'>, face: ResultFigure['face'] = 'neutral', side: 0 | 1 = 0): ResultFigure =>
    ({ skin: normSkinRef(look.skin), fill: (COLORS[look.color as ColorName] ?? COLORS[DEFAULT_COLOR])[0], face, side, colorEffects: ctx.query.features.skins });

  /** Whether this player may choose a public room: a guest may not, because the list names the host by the profile of an account. */
  function openable(): boolean {
    const { canOpen } = cup.list(), v = cup.view();
    return editing ? !v.players.some(p => p.me && p.guest) && (canOpen || v.settings.open === true) : canOpen;
  }
  function drawForm(): void {
    const open = openable(), list = cup.list(), isOpen = open && draft.open;
    $('cup-access').hidden = !open && list.profile !== false;
    // Without a public room there is nothing to choose: the row names the room and the note says why.
    if (open) choiceStrip($('cup-open'), [{ value: false, label: t('cup.private') }, { value: true, label: t('cup.public') }], isOpen, open => { draft.open = open; render(); }, 'l-cup-open');
    else $('cup-open').textContent = t('cup.private');
    $('cup-open').className = open ? 'strip' : 'row-value';
    const note = cupNote(list, isOpen);
    $('cup-open-note').hidden = !note;
    $('cup-open-note').textContent = note ? t(note) : '';
    choiceStrip($('cup-places'), TOUR_PLACES.map(value => ({ value, label: String(value) })), draft.places, places => { draft.places = places; render(); }, 'l-cup-places');
    Object.assign(draft.rules, { setsMode: cupRules(draft.places, draft.rules).setsMode });
    draft.rules.custom.sets = Math.min(draft.rules.custom.sets, cupMaxSets(draft.places));
    const min = cupMinutes(draft.places, draft.rules);
    $('cup-length').textContent = min === null ? '' : t('cup.length', { n: draft.places, min });
    drawRules();
  }

  function roomCard(r: Omit<CupRoom, 'look' | 'open'>, name: string, own: boolean): string {
    const missing = r.places - r.taken, act = t(own ? 'screens.common.back' : 'cup.join');
    return `<li class="cup-room"><span class="cup-disc">${beachFigure()}</span><span class="cup-who"><b>${esc(name)}</b><small>${esc([tourRuleLine(r.rules), r.friend ? t('cup.friends') : ''].filter(Boolean).join(' · '))}</small></span>`
      + `<span class="cup-count"><b>${esc(missing ? t('cup.missing', { n: missing }) : t('cup.taken'))}</b><small>${esc(t('cup.count', { n: r.taken, m: r.places }))}</small></span>`
      + `${own || missing ? `<button type="button" class="btn${own ? '' : ' primary'}" data-room="${esc(r.room)}" aria-label="${esc(`${act}: ${name}`)}">${esc(act)}</button>` : ''}</li>`;
  }
  /** The own room first, then those of friends; a full one last. */
  function drawList(v: CupView): void {
    const { state, rooms } = cup.list(), held = focusKey(main), mine = v.phase === 'room' && v.owner && v.token ? v.owner : null;
    const others = rooms.filter(r => r.room !== v.token).sort((a, b) => Number(b.friend) - Number(a.friend) || Number(a.taken >= a.places) - Number(b.taken >= b.places));
    const cards = [...(mine ? [roomCard({ room: v.token!, friend: false, places: v.settings.places, taken: v.players.length, rules: v.settings.rules }, mine.me ? t('cup.mine') : t('cup.of', { name: mine.look.name }), true)] : []),
      ...others.map(r => roomCard({ ...r, friend: r.friend && !r.open }, t('cup.of', { name: r.look.name }), false))];
    const say = state === 'failed' ? t('cup.offline') : v.reason ? t(REASONS[v.reason]) : '';
    writeTop('', []);
    const p = ctx.session.profile, colorEffects = ctx.query.features.skins;
    if (cards.length) writeMain(`<ul class="cup-rooms">${cards.join('')}</ul>`, [...(mine ? [mine] : []), ...others].map(r => figure(r.look)));
    else if (state === 'ready') writeMain(emptyState({ scene: 'cup', title: t('cup.none'), text: t('cup.noneText'), textClass: 'cup-none' }), [emptyFigure(p, colorEffects)]);
    else writeMain(`<p class="cup-note" role="status">${esc(t(state === 'failed' ? 'cup.offline' : 'cup.connecting'))}</p>`, []);
    refocus(main, held);
    // Below the rooms the note would be out of sight on a small screen; the foot always shows.
    writeFoot(`${say && (cards.length || state !== 'failed') ? `<p role="status">${esc(say)}</p>` : ''}${state === 'failed' ? `<span class="left">${side('reload', 'cup.rejoin', 'reload')}</span>` : ''}${button('create', 'cup.create', 'primary')}`);
  }

  function drawRoom(v: CupView): void {
    const host = v.players.some(p => p.me && p.host), chosen = host ? v.players.find(p => p.id === picked && !p.me) : undefined;
    writeTop(`<div class="cup-head"><span class="rule-pills"><span class="pill">${esc(t(v.settings.open && !v.players.some(p => p.host && p.guest) ? 'cup.public' : 'cup.private'))}</span></span><b>${esc(t('cup.filled', { n: v.players.length, m: v.settings.places }))}</b><span class="rule-pills">${tourRulePills(v.settings.rules)}</span>${host ? button('change', 'cup.edit') : ''}</div>${v.watchable ? `<p class="cup-watch">${esc(t('cup.watchNote'))}</p>` : ''}`, []);
    const place = (p: CupView['players'][number]): string => {
      const badge = p.host ? `<span class="cup-badge host">${esc(t('cup.host'))}</span>` : !p.on ? `<span class="cup-badge">${esc(t('cup.away'))}</span>` : p.guest ? `<span class="cup-badge">${esc(t('cup.guest'))}</span>` : '';
      const body = `${beachPicture({ frame: 'card', sky: 'online', figures: 1, className: 'cup-pic' })}<b>${esc(p.look.name)}</b>${badge}`;
      return host && !p.me ? `<button type="button" class="cup-place" data-player="${p.id}">${body}</button>` : `<div class="cup-place">${body}</div>`;
    };
    const held = focusKey(main);
    writeMain(`<div class="cup-grid">${v.players.map(place).join('')}${`<div class="cup-place free"><b>${esc(t('cup.free'))}</b></div>`.repeat(v.settings.places - v.players.length)}</div><div class="cup-pick" hidden><b></b><span>${button('kick', 'cup.kick')}${button('ban', 'cup.ban', 'danger')}</span></div><p class="cup-note"></p>`, v.players.map(p => figure(p.look)));
    for (const b of main.querySelectorAll<HTMLElement>('[data-player]')) b.setAttribute('aria-pressed', String(Number(b.dataset.player) === chosen?.id));
    const bar = main.querySelector<HTMLElement>('.cup-pick')!;
    bar.hidden = !chosen; bar.querySelector('b')!.textContent = chosen?.look.name ?? '';
    const say = !host ? t('cup.waitHost', { name: v.players.find(p => p.host)?.look.name ?? '' }) : canStart(v) ? '' : t('cup.needMore');
    main.querySelector('.cup-note')!.textContent = [say, v.players.some(p => p.guest) ? t('cup.guestPay') : ''].filter(Boolean).join(' ');
    refocus(main, held);
    // A guest has no start: sharing the room is then the main action.
    // With others in the room a tournament is under way (#3257): the door icon asks first.
    writeFoot(asking ? `<p>${esc(t('cup.leaveAsk'))}</p><span class="left">${button('stay', 'screens.common.back')}</span>${button('leave', 'cup.leave', 'danger-fill')}`
      : `<span class="left">${side(v.players.length > 1 ? 'ask' : 'leave', 'cup.leave', 'exit')}</span>${ctx.invites?.canInvite() ? side('invite', 'cup.invite', 'invite') : ''}${host ? side('share', 'cup.share', 'share') + button('start', 'cup.start', 'primary', { n: v.players.length }, !canStart(v)) : button('share', 'cup.share', 'primary')}`);
  }

  /** The friends who are online, each with the way to ask them; the others get the link. */
  function drawInvites(invites: TourInvitesUi): void {
    const friends = invites.friends(), problem = invites.problem(), held = focusKey(main);
    const rows = friends.map(f => `<li class="cup-friend"><span class="cup-disc">${f.look ? beachFigure() : ''}</span><span><b>${esc(f.name)}</b><small>${esc(t(f.state === 'match' ? 'screens.friends.groupMatch' : 'screens.friends.groupOnline'))}</small></span>${
      f.state === 'online' ? `<button type="button" class="btn${f.invited ? '' : ' primary'}" data-friend="${esc(f.publicId)}" aria-label="${esc(`${t(f.invited ? 'cup.invited' : 'cup.inviteGo')}: ${f.name}`)}"${f.invited ? ' disabled' : ''}>${esc(t(f.invited ? 'cup.invited' : 'cup.inviteGo'))}</button>` : ''}</li>`);
    writeTop('', []);
    writeMain(`${rows.length ? `<ul class="cup-friends">${rows.join('')}</ul>` : `<p class="cup-note">${esc(t('cup.inviteNone'))}</p>`}<p class="cup-hint">${esc(t('cup.inviteHint'))}</p>`,
      friends.flatMap(f => (f.look ? [figure({ ...f.look, skin: { id: f.look.skin, parts: f.look.parts } })] : [])));
    refocus(main, held);
    // In the foot, which never scrolls away.
    writeFoot(`${problem ? `<p role="status">${esc(t(INVITE_ERRORS[problem.reason], { name: problem.name }))}</p>` : ''}<span class="left">${side('share', 'cup.share', 'share')}</span>${button('invited', 'screens.profile.done', 'primary')}`);
  }

  function turnBox(v: CupView, turn: CupTurn): { html: string; looks: ResultFigure[]; gone?: boolean } {
    const text = (title: string, line: string): string => `<h3>${esc(title)}</h3><p>${line}</p>`;
    if (turn.kind === 'out') return { html: text(t('cup.out'), esc(t('cup.outText'))), looks: [] };
    if (turn.kind === 'told') return { html: text(t('cup.told'), esc(t('cup.toldText'))), looks: [] };
    if (turn.kind === 'stranded') return { html: text(t('cup.cannot'), esc(t('cup.cannotText'))), looks: [] };
    if (turn.kind === 'wait') {
      const from = turn.after && v.matches[turn.after.index];
      const line = turn.after ? [t('cup.waitText', { n: turn.after.n }), from?.st === 'live' ? t('cup.waitScore', { score: from.score.join(':') }) : ''].filter(Boolean).join(' ') : '';
      return { html: text(t('cup.wait', { round: turn.round }), esc(line)), looks: [] };
    }
    const own = v.matches[turn.index]!, me = v.players.find(p => p.me)!, other = v.players[turn.opponent]!, name = other.look.name;
    const mine = own.ready[turn.side], theirs = own.ready[turn.side === 0 ? 1 : 0], gone = turn.kind === 'ready' && !other.on;
    const state = (ready: boolean, lost: boolean): string => `<small class="${lost ? 'lost' : ready ? 'ready' : ''}">${esc(t(lost ? 'cup.lost' : ready ? 'cup.ready' : 'cup.notReady'))}</small>`;
    const face = (look: WatchLook, note: string, lost = false): string => `<div class="cup-face${lost ? ' lost' : ''}"><span class="cup-disc">${beachFigure()}</span><span><b>${esc(look.name)}</b>${note}</span></div>`;
    const live = turn.kind === 'live';
    const line = live ? '' : gone ? withTime(t('cup.goneText', { name, time: TIME })) : withTime(mine ? t('cup.readyDone', { name, time: TIME }) : t('cup.readyText', { time: TIME }));
    return {
      html: `<h3>${esc(live ? t('cup.starting') : gone ? t('cup.goneTitle', { name }) : t('cup.next', { round: turn.round }))}</h3>
        <div class="cup-vs">${face(me.look, live ? '' : state(mine, false))}<span class="vsbig">VS</span>${face(other.look, live ? '' : state(theirs, gone), gone)}</div>
        ${own.again && !live ? `<p>${esc(t('cup.again'))}</p>` : ''}${line && `<p>${line}</p>`}`,
      looks: [figure(me.look), figure(other.look, gone ? 'lost' : 'neutral', 1)], gone,
    };
  }
  function drawBracket(v: CupView, own: Match | null): void {
    const tour = v.tour!, scroller = main.querySelector('.bracket'), left = scroller?.scrollLeft ?? 0;
    const result = (m: Match): string => {
      const r = v.matches[tour.order.indexOf(m)];
      if (!r || r.st === 'wait' || r.st === 'ready') return '';
      const score = (v.settings.rules.custom.on ? v.settings.rules.custom.sets : v.settings.rules.setsMode) > 1 && r.st === 'done' ? r.sets.join(':') : r.score.join(':');
      if (r.st === 'live') return `<span class="cup-live">${esc(t('watch.live'))} ${score}</span>`;
      // A free pass has a winner, but nobody played it.
      return m.winner === null || r.how === null ? '' : `<span class="match-score">${r.how === 'gone' ? esc(t('cup.byAbsence')) : r.how === 'drawn' ? esc(t('cup.byLot')) : score}</span>`;
    };
    const watch = (m: Match): string => {
      const i = tour.order.indexOf(m), may = v.matches[i]?.watch;
      if (!may) return '';
      const names = [m.a, m.b].map(p => tour.players[p!]!.name).join(` ${t('screens.replays.vs')} `), label = t(may === 'open' ? 'watch.open' : 'watch.full');
      return `<button type="button" class="btn" data-watch="${i}" aria-label="${esc(`${label}: ${names}`)}"${may === 'open' ? '' : ' disabled'}>${esc(label)}</button>`;
    };
    // Every point draws the bracket again: the focus stays on its button.
    const held = focusKey(main);
    if (!writeMain(`<div class="cup-bracket">${bracketHtml(tour, { next: own, foot: result, side: watch })}</div>`, [])) return;
    refocus(main, held);
    const next = main.querySelector('.bracket')!;
    if (scroller) next.scrollLeft = left;
  }
  function drawRun(v: CupView): void {
    const tour = v.tour!, turn = cupTurn(v, t('tour.round.third')), box = turnBox(v, turn), own = turn.kind === 'out' ? null : tour.order[turn.index]!;
    writeTop(`<section class="cup-turn${box.gone ? ' gone' : ''}">${box.html}</section>`, box.looks);
    until = turn.kind === 'ready' ? v.matches[turn.index]!.until : null;
    drawBracket(v, own);
    const key = turn.kind === 'out' ? '' : String(turn.index);
    if (key !== shownTurn) {
      shownTurn = key;
      // The own match stands in view, once: afterwards the player scrolls.
      const at = main.querySelector<HTMLElement>('.match.next'), scroller = main.querySelector<HTMLElement>('.bracket');
      if (at && scroller) scroller.scrollLeft = at.offsetLeft - (scroller.clientWidth - at.offsetWidth) / 2;
    }
    const waits = turn.kind === 'ready' && !v.matches[turn.index]!.ready[turn.side];
    writeFoot(asking ? `<p>${esc(t('cup.giveUpAsk'))}</p><span class="left">${button('stay', 'screens.common.back')}</span>${button('leave', 'cup.giveUpGo', 'danger-fill')}`
      : `<span class="left">${turn.kind === 'out' ? `${button('menu', 'cup.menu')}${button('new', 'cup.new')}` : button('ask', 'cup.giveUp', 'danger')}</span>${waits ? button('ready', 'cup.ready', 'primary', {}, !v.linked) : ''}`);
  }
  function setPrize(gold: number | null): void {
    const el = $('cup-prize'), html = gold === null ? '' : `<span class="pill changed">${esc(t('cup.prize', { n: gold }))}</span>`;
    el.hidden = gold === null;
    if (el.innerHTML !== html) el.innerHTML = html;
  }
  function drawEnd(v: CupView): void {
    const tour = v.tour!, { first, second, third } = podium(tour), sets = v.settings.rules.custom.on ? v.settings.rules.custom.sets : v.settings.rules.setsMode;
    showPodium([first, second, third].flatMap(p => (p === null ? [] : [{ name: v.players[p]!.look.name, fill: figure(v.players[p]!.look).fill, skin: normSkinRef(v.players[p]!.look.skin) }])), ctx.query.features.skins);
    writeTop('', []);
    setPrize(v.prize);
    const cell = (n: number): string => `<td>${n}</td>`;
    // A match of more sets tells only its last set, so its points would mislead.
    const rows = cupTable(tour, v.matches).map(r => `<tr><td><i class="dot" style="background:${COLORS[tour.players[r.player]!.color][0]}"></i>${esc(tour.players[r.player]!.name)}</td>${cell(r.games)}${cell(r.wins)}${sets === 1 ? cell(r.points) : ''}</tr>`);
    const head = (['menu.tour.col.player', 'menu.tour.col.games', 'menu.tour.col.wins', ...(sets === 1 ? ['menu.tour.col.points' as const] : [])] as const).map(k => `<th>${esc(t(k))}</th>`).join('');
    writeMain(`<h2 class="section-head">${esc(t('menu.tour.stats'))}</h2><div class="statscroll"><table class="stats"><tr>${head}</tr>${rows.join('')}</table></div><div class="cup-bracket">${bracketHtml(tour, { next: null, foot: m => { const r = v.matches[tour.order.indexOf(m)]; return r?.how === 'played' ? `<span class="match-score">${(sets > 1 ? r.sets : r.score).join(':')}</span>` : ''; } })}</div>`, []);
    writeFoot(`<span class="left">${side('menu', 'cup.menu', 'home')}</span>${button('new', 'cup.new', 'primary')}`);
  }

  /** The key of the focused control under `host`, so that new markup hands the focus on. */
  const focusKey = (host: HTMLElement): string | null => { const a = document.activeElement as HTMLElement | null; return a && host.contains(a) ? (a.dataset.act ? `[data-act="${a.dataset.act}"]` : a.dataset.player ? `[data-player="${a.dataset.player}"]` : a.dataset.room ? `[data-room="${a.dataset.room}"]` : a.dataset.friend ? `[data-friend="${a.dataset.friend}"]:enabled` : a.dataset.watch ? `[data-watch="${a.dataset.watch}"]` : '') : null; };
  function refocus(host: HTMLElement, key: string | null): void {
    if (key === null || host.contains(document.activeElement)) return;
    ((key && host.querySelector<HTMLElement>(key)) || $('cup-back')).focus({ preventScroll: true });
  }
  function writeFoot(html: string): void {
    if (html === shownFoot) return;
    const held = focusKey(foot);
    shownFoot = html; foot.innerHTML = html;
    refocus(foot, held);
  }
  function title(v: CupView): string {
    if (v.page === 'list') return t('cup.list');
    if (v.page === 'form') return t('cup.create');
    if (editing) return t('cup.change');
    if (inviting) return t('cup.invite');
    if (v.phase === 'over') { const { first } = podium(v.tour!); return first === null ? t('cup.over') : t('cup.wins', { name: v.players[first]!.look.name }); }
    return (v.phase === 'room' || v.phase === 'running') && v.owner ? v.owner.me ? t('cup.mine') : t('cup.of', { name: v.owner.look.name }) : t('cup.title');
  }
  function tick(): void {
    const node = top.querySelector('.cup-time');
    if (node && until !== null) node.textContent = formatSeconds(Math.max(0, Math.ceil((until - cup.now()) / 1000)));
  }
  function draw(): void {
    const v = cup.view();
    if (v.page !== 'room' || v.phase !== 'room' || !v.players.some(p => p.me && p.host)) { editing = false; picked = null; }
    const invites = ctx.invites;
    if (!invites?.canInvite()) inviting = false;
    // A question stands only for the phase it was asked in (#3257): a start turns "leave" into "give up", which is asked anew.
    if (asking !== v.phase || v.page !== 'room' || (v.phase === 'room' && v.players.length < 2)) asking = null;
    if (v.phase !== 'running') { shownTurn = ''; until = null; }
    const listing = v.page === 'list', making = v.page === 'form' || editing;
    if (v.page !== 'room') inviting = false;
    // The form asks as well: only a server that has the list knows public rooms.
    if (listing || (making && cup.list().state !== 'ready')) cup.refresh();
    el.dataset.phase = listing ? 'list' : making ? 'new' : v.phase;
    applyI18n(el);
    if (!el.hidden) setCardTitle(title(v));
    wayBack.render();
    form.hidden = !making; top.hidden = making || offered() !== null; main.hidden = making;
    $('cup-link').hidden = making || listing || v.linked || (v.phase !== 'room' && v.phase !== 'running');
    if (v.phase !== 'over') { showPodium([], false); setPrize(null); }
    // The foot first: the rules draw their reset button in it.
    if (making) { writeFoot(`${editing ? `<span class="left">${side('cancel', 'screens.common.cancel', 'cancel')}</span>` : ''}${resetButtonHtml('cupcu-')}${editing ? button('save', 'cup.save', 'primary') : button('open', 'cup.openRoom', 'primary')}`); drawForm(); return; }
    if (listing) { drawList(v); return; }
    if (inviting && invites) { drawInvites(invites); return; }
    switch (v.phase) {
      case 'room': drawRoom(v); break;
      case 'running': if (v.tour) drawRun(v); break;
      case 'over': drawEnd(v); break;
      case 'connecting': writeTop('', []); writeMain(`<p class="cup-note" role="status">${esc(t('cup.connecting'))}</p>`, []); writeFoot(button('leave', 'screens.common.cancel')); break;
      case 'ended':
        writeTop('', []);
        writeMain(`<div class="cup-ended"><h3>${esc(t('cup.endTitle'))}</h3><p>${esc(t(REASONS[v.reason ?? 'offline']))}</p></div>`, []);
        writeFoot(`<span class="left">${side('menu', 'cup.menu', 'home')}</span>${NO_RETRY.includes(v.reason) ? button('new', 'cup.create', 'primary') : button('retry', 'cup.rejoin', 'primary')}`);
    }
    tick();
  }
  function render(): void { keepControlFocus(form, draw); }

  async function share(): Promise<void> {
    const { token } = cup.view();
    if (!token) return;
    const url = cupLink(location, token);
    if (navigator.share) { try { await navigator.share({ title: t('cup.shareTitle'), url }); return; } catch (e) { if ((e as DOMException).name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(url); toast(t('online.status.copied')); } catch { toast(url); }
  }
  const settings = (): CupSettings => ({ places: draft.places, rules: cupRules(draft.places, draft.rules), ...(draft.open && openable() ? { open: true } : {}) });
  const acts: Record<Act, () => void> = {
    open: () => { cup.create(settings()); },
    save: () => { cup.change(settings()); editing = false; },
    cancel: () => { editing = false; },
    change: () => { const now = cup.view().settings; editing = true; draft.open = now.open === true; draft.places = now.places; Object.assign(draft.rules, { turbo: now.rules.turbo, setsMode: now.rules.setsMode }); Object.assign(draft.rules.custom, now.rules.custom); },
    share: () => { void share(); },
    start: () => { cup.start(); },
    // The answer to a question of an earlier phase does nothing: the room may have started meanwhile, and leaving would give up.
    leave: () => { if (asking && asking !== cup.view().phase) return; cup.leave(); ctx.home.to('m-sub'); },
    kick: () => { if (picked !== null) cup.kick(picked); picked = null; },
    ban: () => { if (picked !== null) cup.ban(picked); picked = null; },
    ready: () => { const turn = cupTurn(cup.view(), ''); if (turn.kind === 'ready') cup.ready(turn.index); },
    ask: () => { asking = cup.view().phase; }, stay: () => { asking = null; },
    menu: () => { if (cup.view().phase !== 'running') cup.leave(); ctx.home.to('m-sub'); },
    new: () => { cup.leave(); cup.go('form'); },
    create: () => { cup.go('form'); },
    reload: () => { cup.refresh(true); },
    retry: () => { cup.retry(); },
    invite: () => { inviting = true; ctx.invites?.opened(); },
    invited: () => { inviting = false; },
  };
  el.addEventListener('click', e => {
    const act = closestTarget(e, '[data-act]')?.dataset.act as Act | undefined, player = closestTarget(e, '[data-player]')?.dataset.player, friend = closestTarget(e, '[data-friend]')?.dataset.friend, room = closestTarget(e, '[data-room]')?.dataset.room,
      watch = closestTarget(e, '[data-watch]')?.dataset.watch;
    if (watch !== undefined) { cup.watch(Number(watch)); return; }
    if (friend !== undefined) ctx.invites?.invite(friend); else if (room !== undefined) cup.join(room); else if (act) acts[act](); else if (player !== undefined) picked = picked === Number(player) ? null : Number(player); else return;
    if (!el.hidden) render();
    // The door asks with the focus on "Back"; "Back" returns it to the door.
    const next = act === 'ask' ? 'stay' : act === 'stay' ? 'ask' : null;
    if (next) foot.querySelector<HTMLElement>(`[data-act="${next}"]`)?.focus({ preventScroll: true });
  });
  // Back goes from the list of friends and from the settings to the room first, from the form and the room to the list.
  $('cup-back').addEventListener('click', () => {
    const { page, phase } = cup.view();
    if (inviting || editing) { inviting = editing = false; render(); }
    else if (page === 'list' || phase === 'running' || phase === 'over') ctx.home.to('m-sub');
    else { cup.go('list'); render(); }
  });
  setInterval(() => { if (el.hidden) return; tick(); if (cup.view().page === 'list') cup.refresh(); }, 250);
  return { el, def: CUP_DEF, render, open: () => { inviting = false; ctx.router.show(CUP_DEF.id); render(); }, noPlace: () => { toast(t('watch.fullText')); } };
}
