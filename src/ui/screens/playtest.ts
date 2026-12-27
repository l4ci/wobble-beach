import '../../styles/screens/playtest.css';
import { buttonLabel, keyLabel } from '../../config/binding-labels';
import { DEFAULT_BINDINGS } from '../../config/bindings';
import { SPIKE_COOLDOWN } from '../../config/moves';
import { TICK_HZ } from '../../config/constants';
import type { Device, TouchJump } from '../../config/types';
import { t, type TextKey } from '../../i18n';
import { chips } from '../components/chips';
import { closeButton } from '../components/close-button';
import { deviceIcon } from '../components/device-icons';
import { icon } from '../components/icon';
import { modeScene, paintModeScenes } from '../components/mode-icons';
import { mountPlaytestQuestion } from '../components/playtest-question';
import type { SessionView } from '../context';
import { PLAYTEST_MOVES, type PlaytestMove, type PlaytestPorts } from '../contracts/playtest';
import { esc, replay } from '../dom';
import { applyI18n } from '../i18n-dom';
import type { HomeReturn, ScreenRouter } from '../router';
import { diffKey } from '../text-keys';
import { PLAYTEST_DEF } from './defs';
import { insertCard, setCardTitle, type ScreenHandle } from './types';

/** The devices of the control list. Mouse players use the keys, tilt players the button. */
const DEVICES = ['wasd', 'touch', 'gamepad'] as const satisfies readonly Device[];
type Shown = typeof DEVICES[number];

/** The slice of the session the control texts read. */
type Controls = Pick<SessionView, 'bindings' | 'touchJump'>;

/** How one device does one move, in the player's own keys and with the touch jump they chose. */
export function controlText(move: PlaytestMove, device: Shown, s: { bindings: Controls['bindings']; touchJump: TouchJump }): string {
  if (move === 'spike') return t('playtest.twice', { key: t('playtest.jump') });
  if (device === 'touch') {
    if (s.touchJump === 'stick') return t(move === 'crouch' ? 'playtest.stickHold' : 'playtest.stickDive');
    return t(move === 'crouch' ? 'playtest.hold' : 'playtest.dirTwice', { key: t('playtest.button') });
  }
  // Crouch is the reaction menu's "down" key, as long as it is one of the two the moves use.
  const keys = [s.bindings.wasd.aimDown, s.bindings.arrows.aimDown].filter(k => k === DEFAULT_BINDINGS.wasd.aimDown || k === DEFAULT_BINDINGS.arrows.aimDown) as string[];
  if (device === 'wasd' && keys.length === 0) return t('playtest.noKey');
  const key = device === 'gamepad' ? buttonLabel(1) : keys.length === 2 ? t('playtest.or', { a: keyLabel(keys[0]!), b: keyLabel(keys[1]!) }) : keyLabel(keys[0]!);
  return t(move === 'crouch' ? 'playtest.hold' : 'playtest.dirTwice', { key });
}

const moveHtml = (move: PlaytestMove): string => `<li class="pt-move" id="pt-${move}">
    ${modeScene(move)}
    <div class="pt-words"><h2 data-i18n="playtest.${move}"></h2><p class="pt-how"></p>
    <ul class="pt-keys">${DEVICES.map(d => { const i = deviceIcon(d)!; return `<li data-device="${d}"><span class="inline-icon">${icon(i.id, i.registry)}</span><span></span></li>`; }).join('')}</ul></div>
  </li>`;

const HTML = `<div id="m-playtest" class="cv" hidden>
  <p class="pt-lead" data-i18n="playtest.lead"></p>
  <ul class="pt-moves">${PLAYTEST_MOVES.map(moveHtml).join('')}</ul>
  <p class="pt-count"><span data-i18n="playtest.count"></span> <button type="button" class="linkbtn" id="pt-rate" aria-haspopup="dialog" data-i18n="playtest.rate"></button></p>
  <div class="actions pt-start">
    <span class="chips" id="pt-level"></span>
    <button type="button" class="btn primary" id="pt-bot" data-i18n="playtest.bot"></button>
    <button type="button" class="btn" id="pt-quick" data-i18n="menu.online.quick"></button>
    <button type="button" class="btn" id="pt-friend" data-i18n="playtest.friend"></button>
  </div>
  ${closeButton('pt-back', 'screens.common.close')}
</div>`;

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface PlaytestScreenPorts {
  router: Pick<ScreenRouter, 'show'>;
  home: Pick<HomeReturn, 'to'>;
  session: Controls & Pick<SessionView, 'level'>;
  playtest?: PlaytestPorts;
}

/** The card of the running playtest (#2982): what is tested, how each device does it, and the ways into a match. */
export function mountPlaytest(root: HTMLElement, ctx: PlaytestScreenPorts): ScreenHandle & { open(): void } {
  const el = insertCard(root, PLAYTEST_DEF.id, HTML), port = ctx.playtest;
  const $ = <E extends HTMLElement = HTMLElement>(id: string): E => el.querySelector<E>(`#${id}`)!;
  const question = port?.feedback ? mountPlaytestQuestion(document.body, port.feedback) : null;
  let level = ctx.session.level;
  function render(): void {
    applyI18n(el);
    if (!el.hidden) { setCardTitle(t('menu.mode.playtest')); paintModeScenes(el, null); }
    for (const move of PLAYTEST_MOVES) {
      const row = $(`pt-${move}`), how: TextKey = `playtest.${move}How`;
      row.querySelector('.pt-how')!.textContent = t(how, { seconds: SPIKE_COOLDOWN / TICK_HZ });
      for (const d of DEVICES) row.querySelector(`[data-device=${d}] span:last-child`)!.innerHTML = esc(controlText(move, d, ctx.session));
    }
    chips($('pt-level'), [0, 1, 2].map(value => ({ value, label: t(diffKey(value)) })), level, v => { level = v; render(); });
    $('pt-quick').hidden = $('pt-friend').hidden = !port?.online;
    $('pt-rate').hidden = !question;
  }
  $('pt-bot').addEventListener('click', () => port?.startBot(level));
  $('pt-quick').addEventListener('click', () => port?.online?.quick());
  $('pt-friend').addEventListener('click', () => port?.online?.friend());
  $('pt-rate').addEventListener('click', () => question?.open());
  $('pt-back').addEventListener('click', () => { ctx.home.to('m-sub'); });
  return {
    el, def: PLAYTEST_DEF, render,
    open() { ctx.router.show(PLAYTEST_DEF.id); render(); replay(el); if (port?.feedback?.due()) question?.open(); },
  };
}
