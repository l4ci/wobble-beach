import '../../styles/screens/playtest.css';
import { MOVES_STANDARD, type MovesRules } from '../../config/moves';
import { TICK_HZ } from '../../config/constants';
import { t, type TextKey } from '../../i18n';
import { preferredInputs } from '../../profile/input-selection';
import { chips } from '../components/chips';
import { closeButton } from '../components/close-button';
import { deviceIcon } from '../components/device-icons';
import { icon } from '../components/icon';
import { modeScene, paintModeScenes } from '../components/mode-icons';
import { mountPlaytestQuestion } from '../components/playtest-question';
import type { SessionView, UiActions } from '../context';
import { PLAYTEST_MOVES, type PlaytestMove, type PlaytestPorts } from '../contracts/playtest';
import { esc, replay } from '../dom';
import { localInputCapabilities } from '../device';
import { applyI18n } from '../i18n-dom';
import type { HomeReturn, ScreenRouter } from '../router';
import { diffKey } from '../text-keys';
import { PLAYTEST_DEF } from './defs';
import { controlText, DEVICES, touchLayout, type Controls } from '../playtest-controls';
import { insertCard, setCardTitle, type ScreenHandle } from './types';

const moveHtml = (move: PlaytestMove): string => `<li class="pt-move" id="pt-${move}">
    ${modeScene(move)}
    <div class="pt-words"><h2 data-i18n="playtest.${move}"></h2><p class="pt-how"></p>
    <ul class="pt-keys">${DEVICES.map(d => { const i = deviceIcon(d)!; return `<li data-device="${d}"><span class="inline-icon">${icon(i.id, i.registry)}</span><span></span></li>`; }).join('')}</ul></div>
  </li>`;

const HTML = `<div id="m-playtest" class="cv" hidden>
  <p class="pt-lead" data-i18n="playtest.lead"></p>
  <ul class="pt-moves">${PLAYTEST_MOVES.map(moveHtml).join('')}</ul>
  <div class="actions pt-start">
    <p class="pt-count"><span data-i18n="playtest.count"></span> <button type="button" id="pt-rate" aria-haspopup="dialog" data-i18n="playtest.rate"></button></p>
    <span class="chips" id="pt-level"></span>
    <button type="button" class="btn primary" id="pt-bot" data-i18n="playtest.bot"></button>
    <button type="button" class="btn" id="pt-quick" data-i18n="menu.online.quick"></button>
    <button type="button" class="btn" id="pt-friend" data-i18n="playtest.friend"></button>
  </div>
  ${closeButton('pt-back', 'screens.common.close')}
</div>`;

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface PlaytestScreenPorts {
  router: Pick<ScreenRouter, 'show' | 'visible' | 'onShown'>;
  home: Pick<HomeReturn, 'to'>;
  actions: Pick<UiActions, 'openNews'>;
  session: Controls & Pick<SessionView, 'level' | 'inputPreferences' | 'profile' | 'playtestNumbers'>;
  playtest?: PlaytestPorts;
}

/** The card of the running playtest (#2982): what is tested, how each device does it, and the ways into a match. */
export function mountPlaytest(root: HTMLElement, ctx: PlaytestScreenPorts): ScreenHandle & { open(news?: string): void; from(): string | null; fresh(): Promise<void>; left(finished: boolean, mode: 'bot' | 'online', moves: MovesRules): void } {
  const el = insertCard(root, PLAYTEST_DEF.id, HTML), port = ctx.playtest;
  const $ = <E extends HTMLElement = HTMLElement>(id: string): E => el.querySelector<E>(`#${id}`)!;
  const question = port?.feedback ? mountPlaytestQuestion(document.body, port.feedback) : null;
  let level = ctx.session.level;
  /** The news post the card was opened from (#3082); null after a direct address. It stays over the matches started here. */
  let from: string | null = null;
  function render(): void {
    applyI18n(el);
    if (!el.hidden) { setCardTitle(t('menu.mode.playtest')); paintModeScenes(el, null); }
    const touchJump = touchLayout(ctx.session.touchJump, preferredInputs(ctx.session.inputPreferences, ctx.session.profile?.id ?? null, localInputCapabilities()));
    const numbers = ctx.session.playtestNumbers, cooldown = (numbers === null || numbers === 1 ? MOVES_STANDARD : numbers).spikeCooldown;
    for (const move of PLAYTEST_MOVES) {
      const row = $(`pt-${move}`), how: TextKey = `playtest.${move}How`;
      row.querySelector('.pt-how')!.textContent = t(how, { seconds: cooldown / TICK_HZ });
      for (const d of DEVICES) row.querySelector(`[data-device=${d}] span:last-child`)!.innerHTML = esc(controlText(move, d, { bindings: ctx.session.bindings, touchJump }));
    }
    chips($('pt-level'), [0, 1, 2].map(value => ({ value, label: t(diffKey(value)) })), level, v => { level = v; render(); });
    $('pt-quick').hidden = $('pt-friend').hidden = !port?.online || !port.feedback?.playsOnline();
    $('pt-rate').hidden = !port?.feedback?.offers();
  }
  $('pt-bot').addEventListener('click', () => port?.startBot(level));
  $('pt-quick').addEventListener('click', () => port?.online?.quick());
  $('pt-friend').addEventListener('click', () => port?.online?.friend());
  $('pt-rate').addEventListener('click', () => question?.open(true));
  $('pt-back').addEventListener('click', () => { if (from) ctx.actions.openNews(from); else ctx.home.to('m-sub'); });
  /** The question by itself, when it is due and the card is what the player sees. */
  const askWhenDue = (): void => { if (question && ctx.router.visible() === PLAYTEST_DEF.id && port?.feedback?.due()) question.open(); };
  // Every visit asks the server again until it has answered, so a slow or missing first answer costs one visit and no reload.
  ctx.router.onShown(id => { if (id === PLAYTEST_DEF.id) void port?.feedback?.refresh().then(() => { render(); askWhenDue(); }); });
  const open = (news?: string): void => { if (news) from = news; ctx.router.show(PLAYTEST_DEF.id); render(); replay(el); askWhenDue(); };
  return {
    el, def: PLAYTEST_DEF, render, open, from: () => from, fresh: () => port?.feedback?.refresh() ?? Promise.resolve(),
    /** Back from a playtest match: the card shows again, with the question when it is due. */
    left(finished, mode, moves) { if (finished) port?.feedback?.finished(mode, moves); open(); },
  };
}
