import type { LeaderboardFrom, UiActions } from '../context';
import { formatRating } from '../../config/display-format';
import { defaultSkinRef } from '../../config/skin';
import type { BoardUi } from '../contracts/board';
import type { AccountUi } from '../contracts/account';
import type { LeaderboardScope, LeaderboardScreenState, LeaderboardUi, LeaderboardView } from '../contracts/leaderboard';
import type { ScreenRegistry } from '../contracts/screen-registry';
import type { SessionQuery, SessionView } from '../contracts/session';
import { isPublicId, LEADERBOARD_PODIUM, RANKED_MODES, type BoardContinent, type LeaderboardReply, type LeaderboardRow, type RankedMode } from '@wobble/shared/protocol';
import { COLORS, DEFAULT_COLOR } from '../../data/colors';
import { countryName } from '../../data/countries';
import { loadProfileParts, paintProfileWobble, type ResultFigure, type WornLook } from '../../render/skins/item-image';
import { DEFAULT_SKIN_REF } from '../../render/skins/registry';
import type { ScreenRouter } from '../router';
import { beachFigure, beachPicture, paintBeachPictures, lookFigure } from '../components/beach-picture';
import { onlineCardModel } from '../components/online-card';
import { closeButton } from '../components/close-button';
import { emptyFigure, emptyState, type EmptyScene } from '../components/empty-state';
import { playerRow, rowFigure } from '../components/player-row';
import { modeName } from '../components/profile-rank';
import { flagOf } from '../components/slot';
import { tabRow, type TabSpec } from '../components/tab-row';
import { insertCard, setCardTitle, type ScreenHandle } from './types';
import { $, esc } from '../dom';
import { applyI18n } from '../i18n-dom';
import { t, type TextKey } from '../../i18n';
import { LEADERBOARD_DEF } from './defs';

const HTML = `<div id="m-leaderboard" class="cv menu-style" hidden>
  <div id="lb-top"><div id="lb-modes" hidden></div><div id="lb-scopes"></div><span id="lb-when"></span></div>
  <div id="lb-body"></div>
  <div id="lb-foot" hidden></div>
  ${closeButton('lb-back', 'screens.common.close')}
</div>`;
export { LEADERBOARD_DEF } from './defs';

/** The server's default window, until a reply names its own. */
const ACTIVE_DAYS = 30;
const medal = (rank: number): string | undefined => rank <= 3 ? `place-${rank}` : undefined;
/** Play Ranked in the bar: not at all over a match, disabled while the Play menu disables its Ranked tile. */
type PlayOffer = 'none' | 'disabled' | 'on';

const button = (id: string, key: TextKey, cls = ' primary', disabled = false): string => `<button class="btn${cls}" id="${id}" type="button"${disabled ? ' disabled' : ''}>${esc(t(key))}</button>`;

/** The wobble of a row without a look (#3258): nothing of the player. */
const PLAIN_LOOK: WornLook = { skin: DEFAULT_SKIN_REF.id, parts: [], color: DEFAULT_COLOR };

/**
 * The small wobble of a row, drawn once the row shows (`drawRowLooks`). The markup carries the look, so a new outfit makes new rows.
 * Your own row wears `own`, what this device knows; the others wear the look of their public profile.
 */
const figureOf = (row: LeaderboardRow, own?: WornLook): string =>
  rowFigure(true).replace('<canvas ', `<canvas data-look="${esc(JSON.stringify((row.you && own) || row.look || PLAIN_LOOK))}" `);

/**
 * One list row on the shared player row (#2326): rank, flag, name (a provisional rating says so under it, #2882) and rating; the own
 * row is highlighted. A row with a valid public id links its name to the public profile (#2325). Ranks 1 to 3 carry `place-<rank>`
 * for the medal (#2818): on the list they are the tied players the podium has no step for.
 */
export function leaderboardRow(row: LeaderboardRow, own?: WornLook): string {
  return playerRow({
    name: row.name, country: row.country, publicId: row.publicId, you: row.you, cls: medal(row.rank), note: row.provisional ? t('screens.leaderboard.provisional') : undefined,
    lead: `<span class="lb-rank">${row.rank}</span>${figureOf(row, own)}`, tail: `<span class="lb-rating">${formatRating(row.rating)}</span>`,
  });
}

/** The first three rows on their steps (#2882). The column follows the order (1 in the middle); height, colour and number follow the rank, so tied players stand equal. Every step has a wobble (#3258), so the flag, if there is one, stands on the plate. */
function podium(rows: readonly LeaderboardRow[]): string {
  const place = (r: LeaderboardRow, i: number): string => {
    const [tag, href] = r.publicId !== undefined && isPublicId(r.publicId) ? ['a', ` href="#/p/${r.publicId}"`] : ['span', ''];
    return `<li class="lb-at-${i + 1} ${medal(r.rank)}${r.you ? ' you' : ''}"${r.you ? ' aria-current="true"' : ''}>`
      + `<span class="lb-step">${beachFigure()}<b class="lb-block">${r.rank}</b></span>`
      + `<${tag} class="lb-plate"${href}><span class="lb-plate-name">${esc(r.name)}</span>${r.provisional ? `<small>${esc(t('screens.leaderboard.provisional'))}</small>` : ''}`
      + `<span class="lb-plate-foot">${r.country !== 'XX' ? flagOf(r.country) : ''}<b class="lb-plate-rating">${formatRating(r.rating)}</b></span></${tag}></li>`;
  };
  return beachPicture({ frame: 'stage', sky: 'online', className: 'lb-stage', content: `<ol class="lb-steps">${rows.map(place).join('')}</ol>` });
}

/**
 * The bar at the bottom (#2882): your wobble with rank and rating, or one sentence with at most one button. `play`: a search may start from here.
 * `mode` (#2926), only from a server with both modes: the words name it, and Play Ranked searches in it.
 */
export function leaderboardBar({ me, activeDays, mode }: Pick<LeaderboardReply, 'me' | 'activeDays' | 'mode'>, play: PlayOffer, hidden = false): string {
  const say = (text: string, action = ''): string => `<p class="lb-say">${esc(text)}</p>${action}`;
  const named = mode && { mode: modeName(mode) };
  const ranked = play === 'none' ? '' : button('lb-play', 'screens.leaderboard.play', ' primary', play === 'disabled');
  const text = (): string => {
    // A ranked match alone lists nobody who is hidden, so the visibility comes first. The server does not name it for a player without a rating.
    if (me.state === 'hidden' || (me.state === 'inactive' && me.hidden) || (hidden && (me.state === 'unrated' || me.state === 'no-entry'))) return say(t('screens.leaderboard.meHidden'), button('lb-change', 'screens.leaderboard.change', ''));
    switch (me.state) {
      case 'listed': return `<p class="lb-place"><span>${esc(named ? t('screens.leaderboard.rankIn', named) : t('screens.leaderboard.rank'))}</span><b>${me.row.rank}</b></p>`
        + `<p class="lb-value"><span>${esc(t(me.row.provisional ? 'screens.leaderboard.provisional' : 'online.rating.label'))}</span><b>${formatRating(me.row.rating)}</b></p>`;
      case 'no-entry': return say(t('screens.leaderboard.meNoEntry'));
      case 'unrated': return say(named ? t('screens.leaderboard.meUnratedIn', named) : t('screens.leaderboard.meUnrated'), ranked);
      case 'inactive': return say(named ? t('screens.leaderboard.meIdleIn', { ...named, days: activeDays }) : t('screens.leaderboard.meIdle', { days: activeDays }), ranked);
      case 'guest': return say(t('screens.leaderboard.meGuest'), button('lb-signin', 'screens.leaderboard.signIn'));
    }
  };
  return `<span class="beach lb-face">${beachFigure()}</span>${text()}`;
}

/** Who is listed, in words beside the tabs: ranked matches of the window the server reports. */
export const leaderboardWhen = (reply: LeaderboardReply | null): string => t('screens.leaderboard.when', { days: reply?.activeDays ?? ACTIVE_DAYS });

/** The scope tabs for a reply (#1699): Global and each regional board the reply carries; Global alone is no choice, so there are none (#2882). */
export function leaderboardScopeTabs(reply: LeaderboardReply | null): TabSpec[] {
  if (!reply?.regional.length) return [];
  const tab = (id: LeaderboardScope, label: string): TabSpec => ({ id, label, controls: 'lb-body', elId: `lb-scope-${id}` });
  return [tab('global', t('screens.leaderboard.scopeGlobal')), ...reply.regional.map(b =>
    tab(b.scope, b.scope === 'continent' ? t(`screens.leaderboard.continent.${b.region as BoardContinent}`) : countryName(b.region)))];
}

/** The Classic and Turbo tabs (#2926), only for a reply that carries both modes. */
export const leaderboardModeTabs = (reply: LeaderboardReply | null): TabSpec[] =>
  reply?.modes ? RANKED_MODES.map(mode => ({ id: mode, label: modeName(mode), controls: 'lb-body', elId: `lb-mode-${mode}` })) : [];

/** What the board area may show: the reply of another mode than the chosen one is no board, only a wait for the right one. */
export const viewOfMode = (view: LeaderboardView, mode: RankedMode): LeaderboardView =>
  view.reply?.modes && view.reply.mode !== mode ? { status: view.status === 'error' ? 'error' : 'loading', reply: null } : view;

/** The selected board; Global when the reply does not carry it (#1699 AC-10). */
const boardOf = (reply: LeaderboardReply, scope: LeaderboardScope): LeaderboardReply => ({ ...reply, ...reply.regional.find(b => b.scope === scope) });

/**
 * The area between the tabs and the bar: a message (no account server, loading, error with Retry, empty board), or the podium with the
 * list below it. A board that is already on screen stays as it is while it reloads: a loading line above it would move every row
 * (#2818); `aria-busy` on the area tells the state.
 */
export function leaderboardBody(view: LeaderboardView, scope: LeaderboardScope = 'global', own?: WornLook): string {
  const message = (text: string, action = '') => `<div class="lb-msg"><p class="lb-status" role="status" aria-live="polite">${esc(text)}</p>${action}</div>`;
  const empty = (scene: EmptyScene, title: TextKey, text: string, action?: string) => emptyState({ scene, title: t(title), text, textClass: 'lb-status', className: 'lb-msg', live: true, action });
  // Without an account server there is no board at all, signed in or not (#2322 AC-8).
  if (view.status === 'off') return empty('chest', 'empty.boardSignin.title', t('screens.leaderboard.signin'), button('lb-signin', 'screens.leaderboard.signIn'));
  const error = view.status === 'error' ? message(t('screens.leaderboard.error'), button('lb-retry', 'screens.leaderboard.retry', '')) : '';
  if (!view.reply) return error || message(t('screens.leaderboard.loading'));
  const { top } = boardOf(view.reply, scope);
  if (top.length === 0) return error || empty('podium', 'empty.board.title', view.reply.mode ? t('screens.leaderboard.emptyIn', { mode: modeName(view.reply.mode) }) : t('screens.leaderboard.empty'));
  const rows = top.slice(LEADERBOARD_PODIUM).map(r => leaderboardRow(r, own)).join('');
  return `${error}<div class="lb-split">${podium(top.slice(0, LEADERBOARD_PODIUM))}<div class="lb-below">${rows ? `<ol class="lb-list lb-board" aria-label="${esc(t('screens.title.leaderboard'))}">${rows}</ol>` : ''}</div></div>`;
}

/**
 * The wobbles of the podium in `leaderboardBody`, in the order of its steps (#2936): `own` for you, the others in the look of their public
 * profile, and the plain wobble where the row brings none (#3258). An item or a colour this version does not know falls back as on that
 * profile. The third step stands on the right and looks to the middle.
 */
export function podiumFigures({ reply }: LeaderboardView, scope: LeaderboardScope = 'global', own: ResultFigure): ResultFigure[] {
  return (reply ? boardOf(reply, scope).top : []).slice(0, LEADERBOARD_PODIUM).map(({ you, look }, i) => {
    const side = i === 2 ? 1 : 0;
    if (you) return { ...own, side };
    return { ...(look ? lookFigure(look, own.face, own.colorEffects) : { ...emptyFigure(null, own.colorEffects), face: own.face }), side };
  });
}

/** A part file that failed to load is asked for again after this long. */
export const ROW_LOOK_RETRY_MS = 5_000;

/**
 * Draws the wobbles of the list rows under `root` that have none yet, each when its row comes into view: a board lists up to 100.
 * The place of a wobble has its size from CSS, so nothing moves when it arrives. While its parts load, or after they failed to, a row
 * shows the plain figure. `colorEffects` false in Purist mode. Stop it before the next markup and when the screen is left.
 */
function drawRowLooks(root: ParentNode, colorEffects: boolean): (() => void) | null {
  const canvases = [...root.querySelectorAll<HTMLCanvasElement>('canvas.fr-look')].filter(c => c.dataset.ready === undefined);
  if (!canvases.length) return null;
  const retries: ReturnType<typeof setTimeout>[] = [];
  let live = true;
  const draw = (canvas: HTMLCanvasElement): void => {
    const look = JSON.parse(canvas.dataset.look!) as WornLook;
    canvas.dataset.fx = String(colorEffects);
    if (paintProfileWobble(canvas, look, colorEffects)) { canvas.dataset.ready = ''; return; }
    loadProfileParts(look).then(() => { if (live) draw(canvas); }, () => { if (live) retries.push(setTimeout(() => seen.observe(canvas), ROW_LOOK_RETRY_MS)); });
  };
  const seen = new IntersectionObserver(entries => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      seen.unobserve(target);
      draw(target as HTMLCanvasElement);
    }
  });
  canvases.forEach(canvas => seen.observe(canvas));
  return () => { live = false; retries.forEach(clearTimeout); seen.disconnect(); };
}

/**
 * Writes `html` into `host` and keeps the row wobbles already drawn: a reload must not blank a row in view. A drawn canvas takes the
 * place of a new one of the same look and paint.
 */
function replaceKeepingLooks(host: HTMLElement, html: string, colorEffects: boolean): void {
  const drawn = [...host.querySelectorAll<HTMLCanvasElement>('canvas.fr-look')].filter(c => c.dataset.ready !== undefined && c.dataset.fx === String(colorEffects));
  host.innerHTML = html;
  if (!drawn.length) return;
  for (const canvas of host.querySelectorAll<HTMLCanvasElement>('canvas.fr-look')) {
    const at = drawn.findIndex(old => old.dataset.look === canvas.dataset.look);
    if (at >= 0) canvas.replaceWith(drawn.splice(at, 1)[0]!);
  }
}

/** What scrolls: the list on a wide window, podium and list together on an upright phone. */
const SCROLLERS = ['.lb-split', '.lb-board'] as const;

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface LeaderboardPorts {
  router: Pick<ScreenRouter, 'show' | 'onShown'>;
  session: Pick<SessionView, 'profile' | 'profiles'>;
  query: Pick<SessionQuery, 'features' | 'phase' | 'online'>;
  actions: { readonly online: Pick<UiActions['online'], 'ranked'> };
  screens: Pick<ScreenRegistry, 'onlineStatus'> & { modeSelect: ScreenHandle & { returnFocus?(id: string): void } };
  cloud?: {
    leaderboard: LeaderboardUi;
    board: Pick<BoardUi, 'view'>;
    /** The guest's Sign in button opens the sign-in (#2322). */
    account: Pick<AccountUi, 'open' | 'ready' | 'view'>;
  } | null;
}
export type LeaderboardHandle = ScreenHandle & {
  /** Opens the screen and remembers `from` for Back; without the account server it shows the sign-in hint (`off`). */
  show(from?: LeaderboardFrom): void;
  /** The opener of the open screen. */
  from(): LeaderboardFrom;
};

/** `back` receives the opener, so Back returns where the player came from. */
export function mountLeaderboard(root: HTMLElement, ctx: LeaderboardPorts, back: (from: LeaderboardFrom) => void): LeaderboardHandle {
  const el = insertCard(root, LEADERBOARD_DEF.id, HTML);
  let opener: LeaderboardFrom = 'direct';
  const clicks: Readonly<Record<string, () => void>> = {
    'lb-retry': () => { void ctx.cloud?.leaderboard.refresh(); },
    'lb-signin': () => { ctx.cloud?.account.open(); },
    // As the Ranked tile of the Play menu: a cancelled search lands there, with the focus on that tile.
    'lb-play': () => { if (playOffer() !== 'on') return; ctx.screens.modeSelect.returnFocus?.('oc-ranked'); ctx.actions.online.ranked(ctx.cloud?.leaderboard.view().reply?.mode); ctx.screens.onlineStatus.open('play'); },
    'lb-change': () => { ctx.cloud?.account.open('visibility'); },
  };
  /** The rule of the Ranked tile (`onlineCardModel`): a start resets the online session, so none over a running search, a found match or without the server. */
  function playOffer(): PlayOffer {
    const { ranked, signIn } = onlineCardModel(ctx.query.online, ctx.cloud?.account ?? null);
    return ctx.query.phase !== 'menu' || !ranked.shown ? 'none' : ranked.disabled || signIn ? 'disabled' : 'on';
  }
  /** You as the other players know you: the profile that stands on the board, else the active one, else a plain wobble. */
  const ownProfile = () => ctx.session.profiles.find(p => p.id === ctx.cloud?.board.view().boardProfileId) ?? ctx.session.profile;
  function worn(): WornLook {
    const own = ownProfile();
    return own ? { skin: own.skin.id, parts: own.skin.parts, color: own.color } : PLAIN_LOOK;
  }
  function look(face: 'cheer' | 'neutral'): ResultFigure {
    const own = ownProfile();
    return { skin: own?.skin ?? defaultSkinRef(), fill: COLORS[own?.color ?? 'Blau'][0], face, side: 0, colorEffects: ctx.query.features.skins };
  }
  /**
   * Writes one part of the screen. Identical markup and look keep the nodes: WebKit drops a click whose pressed node was replaced.
   * A background reload keeps the scroll positions and the focus; another tab starts at the top.
   */
  function part(id: string): { write(html: string, looks: readonly ResultFigure[], board: string): void; leave(): void } {
    let shown: string | null = null, tab: string | null = null, figures: ResizeObserver | null = null, rows: (() => void) | null = null;
    const leave = (): void => { rows?.(); rows = null; };
    const write = (html: string, looks: readonly ResultFigure[], board: string): void => {
      // The picture of an empty state is a beach figure too, and it is the reader's own.
      const dress = html.includes('empty-scene') ? [look('neutral')] : looks;
      const colorEffects = ctx.query.features.skins, next = JSON.stringify([html, dress, board, colorEffects]);
      // The same markup keeps its nodes; after the screen was left, its rows without a wobble are watched again.
      if (shown === next) { rows ??= drawRowLooks($(id), colorEffects); return; }
      shown = next; figures?.disconnect(); leave();
      const host = $(id), active = document.activeElement, focused = host.contains(active) ? active : null;
      const link = focused?.getAttribute('href');
      const again = link ? `a[href="${link}"]` : focused?.id ? `#${focused.id}:not(:disabled)` : SCROLLERS.find(s => host.querySelector(s) === focused);   // a browser may focus a scroller itself
      const tops = SCROLLERS.map(s => board === tab ? host.querySelector(s)?.scrollTop ?? 0 : 0);
      tab = board;
      replaceKeepingLooks(host, html, colorEffects);
      SCROLLERS.forEach((s, i) => { const scroller = host.querySelector(s); if (scroller) scroller.scrollTop = tops[i]!; });
      figures = paintBeachPictures(host, dress);
      rows = drawRowLooks(host, colorEffects);
      for (const [target, run] of Object.entries(clicks)) if (html.includes(`id="${target}"`)) host.querySelector(`#${target}`)?.addEventListener('click', run);
      if (focused) ((again && host.querySelector<HTMLElement>(again)) || $('lb-back')).focus({ preventScroll: true });
    };
    return { write, leave };
  }
  const body = part('lb-body'), foot = part('lb-foot');
  function render(): void {
    applyI18n(el);
    if (!el.hidden) setCardTitle(t('screens.title.leaderboard'));
    const view = ctx.cloud?.leaderboard.view() ?? { status: 'off', reply: null };
    const scope = ctx.cloud?.leaderboard.scope() ?? 'global';
    const chosen = ctx.cloud?.leaderboard.mode() ?? 'classic', shown = viewOfMode(view, chosen), tab = `${chosen}/${scope}`;
    renderTop(view, scope, chosen);
    body.write(leaderboardBody(shown, scope, worn()), podiumFigures(shown, scope, look('cheer')), tab);
    $('lb-body').setAttribute('aria-busy', String(view.status === 'loading'));
    $('lb-foot').hidden = !shown.reply;
    foot.write(shown.reply ? leaderboardBar(boardOf(shown.reply, scope), playOffer(), ctx.cloud?.board.view().visibility !== 'public') : '', [look('neutral')], tab);
  }
  /** The mode tabs (#2926), the scope tabs (#1699) and the window beside them; neither without an account server. The service keeps the selection. */
  function renderTop(view: LeaderboardView, scope: LeaderboardScope, mode: RankedMode): void {
    const modeRow = $('lb-modes'), modes = leaderboardModeTabs(view.reply);
    modeRow.hidden = modes.length === 0;
    if (modes.length) {
      modeRow.setAttribute('aria-label', t('screens.leaderboard.modes'));
      tabRow(modeRow, modes, mode, id => { void ctx.cloud?.leaderboard.selectMode(id as RankedMode); render(); });
    }
    const row = $('lb-scopes'), tabs = leaderboardScopeTabs(view.reply);
    $('lb-top').hidden = view.status === 'off';
    $('lb-top').classList.toggle('pending', !view.reply);
    $('lb-when').textContent = leaderboardWhen(view.reply);
    row.hidden = tabs.length === 0;
    if (tabs.length === 0) return;
    row.setAttribute('aria-label', t('screens.leaderboard.scopes'));
    tabRow(row, tabs, scope, id => { ctx.cloud?.leaderboard.select(id as LeaderboardScope); render(); });
  }
  /**
   * The service reloads the board while the screen is open (#1438). Any way out hides the card, not only Back, so the service reads
   * where the screen is: a closed menu (`closeMenu` hides `#menu` by class) only covers it, as the menu can open again on this screen.
   */
  const where = (): LeaderboardScreenState => el.hidden ? 'closed' : el.closest('.hidden') ? 'covered' : 'shown';
  // Any way to another screen ends the watch on the rows; the next render starts it again.
  ctx.router.onShown(id => { if (id !== LEADERBOARD_DEF.id) body.leave(); });
  $('lb-back').addEventListener('click', () => { ctx.cloud?.leaderboard.close(); back(opener); });
  function show(from: LeaderboardFrom = 'direct'): void {
    opener = from;
    ctx.router.show(LEADERBOARD_DEF.id); render(); ctx.cloud?.leaderboard.open(where);
  }
  render();
  return { el, def: LEADERBOARD_DEF, render, show, from: () => opener };
}
