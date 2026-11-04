import type { UiContext } from '../context';
import type { GameMode } from '../../config/rules';
import type { ScreenDef } from '../router';
import { $, replay } from '../dom';
import { t } from '../../i18n';
import { applyI18n } from '../i18n-dom';
import { insertScreen, type ScreenHandle } from './types';

const HTML = `<div id="m-pause" hidden>
    <div class="pausebg"></div>
    <div class="pausehead head fly" data-i18n="menu.pause.title"></div>
    <div class="plist">
      <button class="fly d1" id="p-resume" data-i18n="menu.pause.resume"></button>
      <button class="fly d2 dim" id="p-setup" data-i18n="menu.pause.setup"></button>
      <button class="fly d2 dim" id="p-settings" data-i18n="menu.pause.settings"></button>
      <button class="fly d3 dim" id="p-main"></button>
    </div>
    <div class="phint" data-i18n="menu.pause.hint"></div>
  </div>`;

/** Zuschauer beenden das Spiel; nach einem menschlichen Match gibt es nichts mehr aufzugeben. */
export function pauseMainLabel(phase: string, mode: GameMode): string {
  if (mode === 'bots') return t('menu.pause.endGame');
  return t(phase === 'over' ? 'menu.pause.leave' : 'menu.pause.giveUp');
}

export const PAUSE_DEF: ScreenDef = { id: 'm-pause', group: 'menu', primary: 'p-resume' };

export function mountPause(root: HTMLElement, ctx: UiContext): ScreenHandle {
  const el = insertScreen(root, PAUSE_DEF.id, HTML);
  applyI18n(el); $('p-main').textContent = pauseMainLabel('play', ctx.session.mode);
  $('p-resume').addEventListener('click', ctx.actions.resumeGame);
  $('p-setup').addEventListener('click', () => { ctx.router.show('m-step2'); ctx.screens.matchSetup.render(); replay($('m-step2')); });
  $('p-settings').addEventListener('click', () => ctx.actions.showSettings('pause'));
  $('p-main').addEventListener('click', () => {
    // Online, giving up tells the other side (`leave`) before the link goes.
    if (ctx.session.mode === 'online') { ctx.actions.online.leave(); ctx.actions.toMainMenu(); } else $('m-main').click();
  });
  return {
    el, def: PAUSE_DEF,
    render() {
      $('p-main').textContent = pauseMainLabel(ctx.session.pausedFrom ?? ctx.query.phase, ctx.session.mode);
      $('p-setup').hidden = ctx.session.mode === 'online';   // the rules are the host's; there is no setup mid-match
    },
  };
}
