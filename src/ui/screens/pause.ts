import type { UiContext } from '../context';
import type { ScreenDef } from '../router';
import { $, replay } from '../dom';
import { insertScreen, type ScreenHandle } from './types';

const HTML = `<div id="m-pause" hidden>
    <div class="pausebg"></div>
    <div class="pausehead head fly">PAUSE</div>
    <div class="plist">
      <button class="fly d1" id="p-resume">WEITER</button>
      <button class="fly d2 dim" id="p-setup">Match-Setup</button>
      <button class="fly d2 dim" id="p-settings">Einstellungen</button>
      <button class="fly d3 dim" id="p-main">Aufgeben</button>
    </div>
    <div class="phint">Esc = Weiter</div>
  </div>`;

/** Nach Spielende gibt es nichts mehr aufzugeben. */
export function pauseMainLabel(phase: string): string { return phase === 'over' ? 'Verlassen' : 'Aufgeben'; }

export const PAUSE_DEF: ScreenDef = { id: 'm-pause', group: 'menu', primary: 'p-resume' };

export function mountPause(root: HTMLElement, ctx: UiContext): ScreenHandle {
  const el = insertScreen(root, PAUSE_DEF.id, HTML);
  $('p-resume').addEventListener('click', ctx.actions.resumeGame);
  $('p-setup').addEventListener('click', () => { ctx.router.show('m-step2'); ctx.screens.matchSetup!.render(); replay($('m-step2')); });
  $('p-settings').addEventListener('click', () => ctx.actions.showSettings('pause'));
  $('p-main').addEventListener('click', () => $('m-main').click());
  return { el, def: PAUSE_DEF, render() { $('p-main').textContent = pauseMainLabel(ctx.session.pausedFrom ?? ctx.session.phase); } };
}
