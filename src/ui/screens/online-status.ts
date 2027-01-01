import { screenDef } from './defs';
import { eventRuleInputs } from '../../config/weekly-event';
import { formatRating, formatSeconds } from '../../config/display-format';
import type { OnlineFailure, OnlineView } from '../../config/online-view';
import type { SessionQuery, SessionView, UiActions } from '../context';
import type { CardOrigin, HomeReturn, ScreenDef, ScreenRouter } from '../router';
import { loadLateTexts, loadTeamTexts, t } from '../../i18n';
import { entryLink } from '../entry-link';
import { accessibleParticipantLabel, participantLabel, type Participant, type ParticipantLabel } from '../../profile/participant-label';
import { visibleFeatures } from '../../profile/features';
import { effSets, customOn, type RuleInputs } from '../../config/rules';
import { COLORS, playerTextColorOnWhite } from '../../data/colors';
import { ROOM_CODE_LENGTH } from '../../config/net';
import { $, esc, replay } from '../dom';
import type { SpectatorsUi } from '../components/spectator-choice';
import { isCompleteCode } from './online-lobby';
import { applyI18n } from '../i18n-dom';
import { participantLabelHtml } from '../components/participant-mark';
import { mountSpinner } from '../components/spinner';
import type { InviteRowHandle } from '../components/invite-row';
import type { RoomFriendsHandle } from '../components/room-friends';
import type { ChallengesUi } from '../contracts/challenges';
import type { FriendsUi } from '../contracts/friends';
import { preloadQr } from '../components/qr-code';
import { TEAM_ROOM } from '../../config/match-policy';
import type { TeamRoom } from './team-room';
import type { RankedMode } from '@wobble/shared/protocol';
import type { AccountUi } from '../contracts/account';
import type { RatingPorts, RatingRead } from '../contracts/online';
import { insertCard, setCardTitle, type ScreenHandle } from './types';
import { closeButton } from '../components/close-button';
import { matchLengthLabel } from '../components/rule-icons';
import { customRulePills, ruleChanges, rulePills, type RulePill } from '../components/rule-pills';
import { modeName } from '../components/profile-rank';
import { turnRefusalKey } from '../text-keys';

/** What a failed connection says; follows the active language. */
export const onlineErrorText = (f: OnlineFailure): string => t(`online.err.${f}`);

/** The host's rules as the read-only labels the guest sees. */
export function ruleLabels(r: RuleInputs): string[] {
  if (customOn(r)) return [t('online.rule.custom'), ...customRulePills(r.custom).map(p => p.label)];
  const n = effSets(r);
  return [t(r.turbo ? 'online.rule.turbo' : 'online.rule.normal'), matchLengthLabel(n)];
}

/** "Direct on the LAN" when the candidate pair is on the local network (`host`), otherwise "Over the internet"; null while unknown. */
export function linkLabel(pairType: string | null): string | null {
  if (pairType === null || pairType === 'unknown') return null;
  return t(pairType === 'host' ? 'online.link.lan' : 'online.link.net');
}

/** The address that opens the waiting room `code` for a friend. */
export function roomLink(loc: Pick<Location, 'origin' | 'pathname'>, rawCode: string): string | null {
  const code = rawCode.toUpperCase();
  return isCompleteCode(code) ? `${entryLink(loc)}?room=${code}` : null;
}

/** The room code in an address like `?room=abcd`, upper-cased; null when it is missing or no complete code. */
export function roomFromSearch(search: string): string | null {
  const raw = new URLSearchParams(search).get('room')?.toUpperCase() ?? '';
  return raw.length === ROOM_CODE_LENGTH && isCompleteCode(raw) ? raw : null;
}

export interface StatusModel {
  kind: 'idle' | 'waiting' | 'connecting' | 'found' | 'failed';
  title: string;
  detail: string;
  /** Room code to hand out (host, while waiting or found). */
  code: string | null;
  /** `label` is the visible drawn mark plus text (`Name (Lv 4)`), `spoken` the full sentence for assistive technology. */
  players: { name: string; color: string; label: ParticipantLabel; spoken: string }[];
  /** One display-only pill per rule that differs from the default (#1623). */
  rules: RulePill[];
  link: string | null;
  canStart: boolean;
  canReload: boolean;
  /** Quick match, 20 s without an opponent: the room link can be handed on. */
  canShare: boolean;
  /** Room opened by code: the room link is shown right away (and can be shared). */
  showLink: boolean;
  /** A bot match can fill the wait, or replace a failed connection. */
  canBot: boolean;
  /** Empty event queue: Standard matchmaking requires a fresh explicit choice. */
  canStandard: boolean;
  /** The shared spinner is up: the handshake runs and nothing else changes on screen. */
  busy: boolean;
  /** The ball spins in the board: a search or a room without its code yet, and the handshake (#1623). */
  spinning: boolean;
  /** Quick match after a failed attempt, or from 30 s of Ranked search (an explicit choice). */
  canQuickInstead: boolean;
  /** The server does not offer Ranked Turbo (#2926): Classic instead, an explicit choice. */
  canClassicInstead: boolean;
  /** Ranked search: somebody waits in this other mode (#2926). Changing to it is an explicit choice. */
  switchTo: RankedMode | null;
  /** Ranked needs an account: the way to sign in. */
  canSignIn: boolean;
  /** Retry runs the same search, room or join again after a failed attempt. */
  canRetry: boolean;
}

/** From this long unpaired the Ranked search offers Quick match (a choice of the player, never automatic). */
export const RANKED_QUICK_OFFER_MS = 30_000;

/** `now` is the monotonic clock of `OnlineDeps.now` (the model stays pure); without it a search shows 0:00. */
export function statusModel(v: OnlineView, showLevel: boolean, now?: number): StatusModel {
  const model = ordinaryStatusModel(v, showLevel);
  if (v.conn.quick && v.conn.phase === 'waiting') {
    const elapsed = Math.max(0, (now ?? v.conn.searchSince) - v.conn.searchSince);
    model.detail = [formatSeconds(elapsed / 1000), model.detail].filter(Boolean).join(' · ');
    if (v.conn.policy.rated) {
      const mode = v.conn.rankedMode;
      model.title = mode ? t('online.status.rankedSearchingIn', { mode: modeName(mode) }) : t('online.status.rankedSearching');
      model.canQuickInstead = elapsed >= RANKED_QUICK_OFFER_MS;
      if (mode && v.conn.otherWaits) model.switchTo = mode === 'turbo' ? 'classic' : 'turbo';
    }
  }
  model.canStandard = !!v.playlist && !!model.canBot;
  if (v.playlist && model.title) {
    model.title = `${t(v.playlist.nameKey)} · ${model.title}`;
    model.rules = ruleChanges(eventRuleInputs(v.playlist, 'online'));
  }
  model.spinning = model.busy || (v.conn.phase === 'waiting' && !model.showLink);
  if (v.conn.turnUnavailable) model.detail = [model.detail, t(turnRefusalKey(v.conn.turnUnavailable))].filter(Boolean).join(' · ');
  return model;
}

function ordinaryStatusModel(v: OnlineView, showLevel: boolean): StatusModel {
  const { conn } = v, host = conn.role === 'host';
  const base: StatusModel = { kind: conn.phase, title: '', detail: '', code: null, players: [], rules: [], link: null, canStart: false, canReload: false, canShare: false, showLink: false, canBot: false, canStandard: false, busy: false, spinning: false, canQuickInstead: false, canClassicInstead: false, switchTo: null, canSignIn: false, canRetry: false };
  switch (conn.phase) {
    case 'failed': {
      const error = conn.error ?? 'other';
      return {
        ...base, title: onlineErrorText(error), canReload: error === 'version', canSignIn: error === 'signin',
        canRetry: ['unreachable', 'no-direct', 'queue-full', 'other', 'ranked'].includes(error),
        canQuickInstead: ['not-found', 'full', 'closed', 'room-expired', 'nobody', 'event-expired', 'event-unavailable', 'signin'].includes(error),
        canClassicInstead: error === 'ranked-turbo',
        canBot: error === 'no-direct' || error === 'nobody',
      };
    }
    case 'waiting':
      if (conn.privateRoom) return { ...base, title: t('online.status.waiting') };
      if (conn.quick) {
        const alt = conn.alternatives;
        return { ...base, title: t('online.status.searching'), detail: alt ? t('online.status.altHint') : '', code: alt && conn.code ? conn.code : null, canShare: alt && !!conn.code, canBot: alt };
      }
      return { ...base, title: t('online.status.waiting'), detail: conn.code ? '' : t('online.status.creating'), code: conn.code || null, canShare: !!conn.code, showLink: !!conn.code };
    case 'connecting':
      if (conn.hostAway) return { ...base, busy: true, title: t('online.status.hostTold'), detail: t('online.status.hostToldDetail') };
      return { ...base, busy: true, title: t('online.status.connecting'), detail: host || conn.quick || conn.privateRoom ? '' : t('online.status.room', { code: conn.code }) };
    case 'found':
      return {
        ...base, title: t('online.status.found'),
        detail: conn.policy.rated && conn.rankedMode ? `${t('menu.online.ranked')} ${modeName(conn.rankedMode)}` : host || conn.quick || conn.privateRoom ? '' : t('online.status.waitStart', { name: v.cosmetics[0].name }),
        code: host && !conn.quick && !conn.privateRoom ? conn.code || null : null,
        players: v.cosmetics.map(c => {
          const p: Participant = { kind: 'human', name: c.name, country: c.country, level: c.level };
          return { name: c.name, color: c.color, label: participantLabel(p, { showLevel }), spoken: accessibleParticipantLabel(p, { showLevel }) };
        }),
        rules: ruleChanges(v.rules), link: linkLabel(conn.pairType), canStart: host && !conn.quick && (!conn.privateRoom || conn.policy === TEAM_ROOM),
      };
    default:
      return base;
  }
}

const HTML = `<div id="m-online-status" class="cv menu-style" hidden>
    ${closeButton('os-back', 'menu.back')}
    <div class="os-spin" id="os-spinner" hidden></div>
    <div class="ostitle" id="os-title" role="status"></div>
    <div class="osdetail" id="os-detail"></div>
    <div class="osrating" id="os-rating" hidden></div>
    <div class="osother" id="os-other" hidden></div>
    <div class="osplayers" id="os-players" hidden></div>
    <div class="rule-pills" id="os-rules" hidden></div>
    <div class="oslink" id="os-link" hidden></div>
    <div id="os-team" hidden></div>
    <div id="os-friends" hidden></div>
    <div id="os-invite" hidden></div>
    <div class="actions" id="os-actions">
      <button class="btn" id="os-standard" data-i18n="event.standardQuick" hidden></button>
      <button class="btn" id="os-bot" data-i18n="online.status.bot" hidden></button>
      <button class="btn" id="os-quick-instead" data-i18n="online.status.quickInstead" hidden></button>
      <button class="btn" id="os-switch" hidden></button>
      <button class="btn" id="os-classic" data-i18n="online.status.classicInstead" hidden></button>
      <button class="btn primary" id="os-start" data-i18n="menu.setup.kickoff" hidden></button>
      <button class="btn primary" id="os-reload" data-i18n="online.status.reload" hidden></button>
      <button class="btn primary" id="os-signin" data-i18n="online.status.signIn" hidden></button>
      <button class="btn primary" id="os-retry" data-i18n="online.status.retry" hidden></button>
    </div>
  </div>`;

/** The room of two against two (#3000) loads on its first use; the online service asks for it before such a match is agreed. */
export const loadTeamRoom = (): Promise<typeof import('./team-room')> => Promise.all([import('./team-room'), loadTeamTexts(), loadLateTexts()]).then(([m]) => m);

export const ONLINE_STATUS_DEF: ScreenDef = screenDef('m-online-status');

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface OnlineStatusPorts {
  spectators?: Pick<SpectatorsUi, 'pills'>;
  router: Pick<ScreenRouter, 'show'>;
  home: HomeReturn;
  actions: Pick<UiActions, 'online'>;
  colorEffects?(): boolean;
  query: Pick<SessionQuery, 'online'>;
  session: SessionView;
  /** Invitations to a friend from a waiting room (#3248); absent where accounts are off. */
  challenges?: ChallengesUi;
  /** The late screens' styles (the friends rows); the app loads them, as for a late screen. */
  lateStyles?(): Promise<void>;
  /** Ranked without an account: the way to the account screen. Absent where accounts are off. */
  cloud?: {
    account: Pick<AccountUi, 'open' | 'view' | 'ready'>;
    friends?: Pick<FriendsUi, 'view' | 'poll' | 'refresh'>;
  /** The own rating under the Ranked timer. Absent where accounts are off: no line. */
    rating: RatingPorts;
  } | null;
}

/** The rating line of a Ranked search, with the name of its mode when the server has two (#2926); null hides it (a failed read never blocks the search). */
export function ratingLine(r: RatingRead, mode: RankedMode | null = null): string | null {
  if (r.state === 'error') return null;
  const named = mode && { mode: modeName(mode) };
  if (r.state === 'unrated') return named ? t('online.rating.unratedIn', named) : t('online.rating.unrated');
  const rating = formatRating(r.rating);
  return named ? t(r.provisional ? 'online.rating.provisionalIn' : 'online.rating.ratedIn', { ...named, rating })
    : t(r.provisional ? 'online.rating.provisional' : 'online.rating.rated', { rating });
}

/** The Ranked search a rating belongs to (its start time); null while no Ranked search waits. */
const rankedSearch = (v: OnlineView): number | null => (v.conn.policy.rated && v.conn.phase === 'waiting' ? v.conn.searchSince : null);

/** Where a search started: the home screen (`m-step1`: Again), the play screen (`m-sub`: Online card, weekly event) or the lobby (`m-online`: host, join, a room link). */
export type OnlineStatusOrigin = Extract<CardOrigin, 'menu' | 'play' | 'lobby'>;

/**
 * How the board opens (#1666). `menu`, `play` and `lobby` start a search there: the origin is recorded and the card flies in.
 * `again` starts the next search from the online end overlay (Ranked again, new room): the card flies in, and the origin of
 * the search that led to the match stays, so Back still lands where that search began.
 * `resume` shows the board again over its search (Settings closed, the menu reopened): it was in place, so no animation.
 * `address` and `history` are a route restore. They keep the router's rule for every screen: a typed or reloaded address
 * flies the card in, a Back/Forward step plays the quick return. Neither records an origin; after a reload Back lands in the lobby.
 */
export type OnlineStatusEntry = OnlineStatusOrigin | 'again' | 'resume' | 'address' | 'history';

export interface StatusEntryDeps {
  router: Pick<ScreenRouter, 'show'>;
  render(): void;
  /** `replay(el, quick)` on the board. */
  replay(quick: boolean): void;
}

export interface StatusEntry {
  open(how: OnlineStatusEntry): void;
  /** The origin of the search being left; it is spent, so the next Back without a new start goes to the lobby. */
  leave(): OnlineStatusOrigin;
}

/** The one way onto the status board: the origin and the animation rule live here, not at each open site. */
export function createStatusEntry(d: StatusEntryDeps): StatusEntry {
  let origin: OnlineStatusOrigin = 'lobby';
  return {
    open(how) {
      if (how === 'menu' || how === 'play' || how === 'lobby') origin = how;
      d.router.show(ONLINE_STATUS_DEF.id); d.render();
      if (how !== 'resume') d.replay(how === 'history');
    },
    leave() { const from = origin; origin = 'lobby'; return from; },
  };
}

export interface OnlineStatusHandle extends ScreenHandle {
  /** Shows and renders the board; see `OnlineStatusEntry` for the origin and the animation of each way in. */
  open(how: OnlineStatusEntry): void;
}

/** Board card in #cardwrap (#1623): waiting, connecting, "Match found" with both looks and the host's rules, and the errors. Reads `query.online`, writes nothing. */
export function mountOnlineStatus(root: HTMLElement, ctx: OnlineStatusPorts): OnlineStatusHandle {
  const el = insertCard(root, ONLINE_STATUS_DEF.id, HTML);
  applyI18n(el);
  // The board stops its spinner timer once it is hidden (Settings, another screen); render() starts it again (#1623).
  const spinner = mountSpinner($('os-spinner'), Math.random, () => !el.hidden);
  // #os-title and #os-detail announce the state; the rotating loading line stays silent on this screen.
  const spinLine = el.querySelector<HTMLElement>('#os-spinner .ws-msg');
  spinLine?.removeAttribute('role'); spinLine?.removeAttribute('aria-live'); spinLine?.setAttribute('aria-hidden', 'true');
  const set = (id: string, text: string | null, html = false): void => {
    const n = $(id); n.hidden = !text;
    if (html) n.innerHTML = text ?? ''; else n.textContent = text ?? '';
  };
  /** One rating read per Ranked search: a new search, its end, Cancel or "Quick match instead" abort the read in flight. */
  let ratingFor: number | null = null, ratingMode: RankedMode | null = null, ratingRead: AbortController | null = null;
  function syncRating(): void {
    const search = rankedSearch(ctx.query.online), mode = ctx.query.online.conn.rankedMode ?? null;
    if (search === ratingFor && (search === null || mode === ratingMode)) return;   // the pass reply may name another mode than the search began with
    ratingRead?.abort(); ratingRead = null;
    ratingFor = search; ratingMode = mode;
    set('os-rating', null);
    if (search === null || !ctx.cloud?.rating) return;
    const read = ratingRead = new AbortController();
    // A late answer paints only into the search it was asked for, never into a later one.
    void ctx.cloud?.rating.read(read.signal, mode ?? 'classic').then(r => {
      if (!read.signal.aborted && rankedSearch(ctx.query.online) === search) set('os-rating', ratingLine(r, mode));
    }, () => {});
  }
  let room: TeamRoom | null = null, asked = false;
  /** The room of two against two, and what it says over the usual words of the board. */
  function teamRoom(v: OnlineView): Partial<StatusModel> | null {
    const on = v.conn.policy === TEAM_ROOM;
    if (on && !asked) { asked = true; void loadTeamRoom().then(m => { room = m.mountTeamRoom(el, ctx); render(); }, () => { asked = false; }); }
    return room?.draw(on ? v : null) ?? null;
  }
  /** The invite row (#3249) loads with the board: the first load of the game has no use for it. */
  let invite: InviteRowHandle | null = null, inviteAsked = false;
  /** Whether the room code is on offer to others now. */
  let offer = false;
  function loadInvite(): void {
    if (inviteAsked) return;
    inviteAsked = true;
    void import('../components/invite-row').then(({ mountInviteRow }) => {
      invite = mountInviteRow({
        row: $('os-invite'), host: el, id: 'os', shareTitle: 'online.status.shareTitle',
        label: '<span data-i18n="online.invite.code"></span> <b id="os-code" class="invite-code"></b>',
        link: () => offer ? roomLink(location, ctx.query.online.conn.code) : null,
      });
      render();
    }, () => { inviteAsked = false; });
  }
  /** The friends of a waiting room (#3248) load with the first such room. */
  let friends: RoomFriendsHandle | null = null, friendsAsked = false;
  function syncFriends(on: boolean): void {
    if (on && !friendsAsked && ctx.challenges && ctx.cloud?.friends) {
      friendsAsked = true;
      void Promise.all([import('../components/room-friends'), loadLateTexts(), ctx.lateStyles?.()]).then(([m]) => { friends = m.mountRoomFriends($('os-friends'), ctx); render(); }, () => { friendsAsked = false; });
    }
    friends?.draw(on, ctx.query.online.conn.policy === TEAM_ROOM);
    el.classList.toggle('with-friends', !$('os-friends').hidden);
  }
  function render(): void {
    const m = { ...statusModel(ctx.query.online, visibleFeatures(ctx.session).progression, performance.now()), ...teamRoom(ctx.query.online) };
    syncRating();
    if (!el.hidden) setCardTitle(t('online.title'));
    set('os-title', m.title);
    set('os-detail', m.detail);
    set('os-players', m.players.length ? m.players.map((p, i) => `<span class="osp" style="color:${playerTextColorOnWhite(COLORS[p.color as keyof typeof COLORS]?.[0] ?? '#8e9aa8')}" role="img" aria-label="${esc(p.spoken)}">${participantLabelHtml(p.label)}</span>${i === 0 ? ` <small>${esc(t('online.status.vs'))}</small> ` : ''}`).join('') : null, true);
    const rules = (ctx.query.online.conn.policy === TEAM_ROOM ? null : ctx.spectators?.pills(ctx.query.online, m.rules)) ?? m.rules;
    set('os-rules', rules.length ? rulePills(rules) : null, true);
    set('os-link', m.link);
    $('os-spinner').hidden = !m.spinning;
    if (m.spinning) spinner.start(); else spinner.stop();
    $('os-start').hidden = !m.canStart;
    $('os-reload').hidden = !m.canReload;
    $('os-bot').hidden = !m.canBot;
    $('os-standard').hidden = !m.canStandard;
    $('os-quick-instead').hidden = !m.canQuickInstead;
    $('os-classic').hidden = !m.canClassicInstead;
    const other = m.switchTo && { mode: modeName(m.switchTo) };
    // The hint can go while the button has the focus: Cancel stays.
    if (!other && document.activeElement === $('os-switch')) $('os-back').focus();
    set('os-other', other && t('online.status.otherWaiting', other));
    set('os-switch', other && t('online.status.switchMode', other));
    $('os-signin').hidden = !m.canSignIn || !ctx.cloud?.account;
    $('os-retry').hidden = !m.canRetry;
    // One next step leads each failure; secondary ways out remain available.
    const primaryActions = m.kind === 'failed'
      ? [m.canReload ? 'os-reload' : m.canSignIn && ctx.cloud?.account ? 'os-signin' : m.canRetry ? 'os-retry' : m.canClassicInstead ? 'os-classic' : 'os-quick-instead']
      : ['os-start', 'os-switch', 'os-reload', 'os-signin', 'os-retry'];
    for (const button of [...$('os-actions').children] as HTMLElement[]) button.classList.toggle('primary', primaryActions.includes(button.id));
    // The invite row (#3249): the code, and Copy, QR code and Share while the room can take a guest. Nothing in a private room.
    offer = m.canShare;
    $('os-invite').hidden = !m.code || !invite;
    if (invite) { $('os-code').textContent = m.code; invite.update(); }
    // The friends list stands where the room is still empty and its code works: never in a quick, reserved, event or playtest room.
    const { playlist, rules: roomRules } = ctx.query.online;
    syncFriends(m.showLink && !playlist && !(roomRules.moves && !roomRules.team));
    // The row and the QR code load with the board, so neither waits once the room has its code.
    if (m.code || !el.hidden) loadInvite();
    if (!el.hidden) preloadQr();
    // The foot (dashed rule) stands only under a visible action.
    $('os-actions').hidden = ![...$('os-actions').children].some(b => !(b as HTMLElement).hidden);
  }
  $('os-standard').addEventListener('click', () => {
    if (statusModel(ctx.query.online, visibleFeatures(ctx.session).progression).canStandard) ctx.actions.online.quick();
  });
  $('os-quick-instead').addEventListener('click', () => {
    if (statusModel(ctx.query.online, visibleFeatures(ctx.session).progression, performance.now()).canQuickInstead) ctx.actions.online.quick();
  });
  // Hides itself with the new search, like Retry below.
  $('os-classic').addEventListener('click', () => { ctx.actions.online.ranked('classic'); $('os-back').focus(); });
  $('os-switch').addEventListener('click', () => {
    const { switchTo } = statusModel(ctx.query.online, visibleFeatures(ctx.session).progression);
    if (switchTo) { ctx.actions.online.ranked(switchTo); $('os-back').focus(); }
  });
  $('os-signin').addEventListener('click', () => ctx.cloud?.account.open());
  // Retry hides itself with the new search: the focus moves to Cancel, which stays.
  $('os-retry').addEventListener('click', () => { ctx.actions.online.retry(); $('os-back').focus(); });
  $('os-bot').addEventListener('click', () => ctx.actions.online.playBotWhileWaiting());
  $('os-start').addEventListener('click', () => ctx.actions.online.start());
  $('os-reload').addEventListener('click', () => location.reload());
  const entry = createStatusEntry({ router: ctx.router, render, replay: quick => replay(el, quick) });
  // Without an earlier history entry the app runs this handler; with one, Back pops to the screen the search started from.
  $('os-back').addEventListener('click', () => {
    spinner.stop();
    ctx.actions.online.leave();
    syncRating();
    ctx.home.back(entry.leave());
  });
  return { el, def: ONLINE_STATUS_DEF, render, open: entry.open };
}
