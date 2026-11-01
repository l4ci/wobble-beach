import type { UiContext } from '../context';
import type { ScreenDef } from '../router';
import { $, replay } from '../dom';
import { insertCard, type ScreenHandle } from './types';

const HTML = `<div id="m-credits" class="cv" hidden>
      <div class="credits">
        <p class="big">Wobble Beach <span style="font-size:13px;opacity:.6;font-family:system-ui">v0.1.0</span></p>
        <p>Ein Beachvolleyball-Spiel mit wabbeligen Blobs – komplett eigenständig entwickelt.</p>
        <h3>Hommage</h3>
        <p>Das Spielprinzip ist eine Verbeugung vor dem Klassiker <b>Blobby Volley</b> (Daniel Skoraszewsky, 2000) und dessen Fortsetzung <b>Blobby Volley 2</b> (Daniel Knobe, Jonathan Sieber u. a., GPL). Wobble Beach ist ein unabhängiges Projekt: Es verwendet weder Code noch Grafiken, Sounds oder Namen der Originale und steht in keiner Verbindung zu deren Entwicklern.</p>
        <h3>Technik</h3>
        <p>Eine einzige HTML-Datei ohne Frameworks. Rendering per <b>Canvas 2D</b> mit Device-Pixel-Ratio-Skalierung; Spielschleife mit festem Zeitschritt (60 Hz, Turbo 75 Hz) über <code>requestAnimationFrame</code>. Physik aus Kreis-Kollisionen (Blob = zwei Kreise, Ball, Netzkante) mit Schlagkontrolle, Hit-Stop und Federmodellen für das Wabbeln. Bot-KI mit Flugbahn-Vorhersage, Schlagplänen und Rubber-Banding. Sound synthetisiert mit der <b>Web Audio API</b> (Oszillatoren, gefiltertes Rauschen) – keine Audiodateien. Eingabe über <b>Pointer Events</b> (Touch-Stick, Maus mit Pointer Lock, Tastatur), Haptik via Vibration API. Hintergrund mit vorgerenderten Wolken- und Sandtexturen, prozeduralem Meer und Gimmicks. Turniere als Single/Double Elimination. Einstellungen und Spieler im <code>localStorage</code>. Schrift: „Luckiest Guy“ (Google Fonts, OFL).</p>
        <h3>Entstehung</h3>
        <p>Konzept, Feedback und Feinschliff: Volker. Umsetzung in Zusammenarbeit mit Claude (Anthropic).</p>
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
