import type { UiContext } from '../context';
import type { ScreenDef } from '../router';
import { $, replay } from '../dom';
import { insertCard, type ScreenHandle } from './types';

const HTML = `<div id="m-credits" class="cv" hidden>
      <div class="credits">
        <p class="big">Wobble Beach <span style="font-size:13px;opacity:.6;font-family:system-ui">v0.1.0</span></p>
        <p>Ein Beachvolleyball-Spiel mit wabbeligen Blobs.</p>
        <h3>Hommage</h3>
        <p>Inspiriert von <a href="https://dos.zone/arcade-volleyball-1987/" target="_blank" rel="noopener"><b>Arcade Volleyball</b></a> (DOS, 1987, Rhett Anderson, COMPUTE!'s Gazette). Das Spielprinzip ist außerdem eine Verbeugung vor dem Klassiker <b>Blobby Volley</b> (Daniel Skoraszewsky, 2000) und dessen Fortsetzung <b>Blobby Volley 2</b> (Daniel Knobe, Jonathan Sieber u. a., GPL). Wobble Beach ist ein unabhängiges Projekt: Es verwendet weder Code noch Grafiken, Sounds oder Namen der Originale und steht in keiner Verbindung zu deren Entwicklern.</p>
        <h3>Entwicklung</h3>
        <p>Entwickelt von <a href="https://volkerotto.net" target="_blank" rel="noopener">Volker</a> mithilfe von <a href="https://github.com/l4ci/rota" target="_blank" rel="noopener">rota</a> und AI.</p>
      </div>
      <div class="actions"><button id="m-credits-back" class="primary">Zurück</button></div>
    </div>`;

export const CREDITS_DEF: ScreenDef = { id: 'm-credits', group: 'menu', primary: 'm-credits-back' };

export interface CreditsHandle extends ScreenHandle { open(): void }

export function mountCredits(root: HTMLElement, ctx: UiContext): CreditsHandle {
  const el = insertCard(root, CREDITS_DEF.id, HTML);
  const s = ctx.session;
  function open(): void {
    ctx.router.show('m-credits'); $('m-title').textContent = 'Credits';
    if (s.profile && !((s.stats[s.profile.id] || {}).secret || {}).credits) ctx.actions.secret('credits');
  }
  $('m-credits-back').addEventListener('click', () => { ctx.router.show('m-step1'); $('m-title').textContent = 'Wobble Beach'; replay($('m-step1')); });
  return { el, def: CREDITS_DEF, render() {}, open };
}
