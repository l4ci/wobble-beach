import type { UiContext, SettingsFrom } from '../context';
import type { ScreenDef } from '../router';
import type { Device, FxFlags, TouchJump } from '../../storage/types';
import { audio } from '../../audio/context';
import { $, replay } from '../dom';
import { mountHelpTip } from '../components/help-tip';
import { chips } from '../components/chips';
import { onDevicePick, touchOptions } from '../components/device-options';
import { insertCard, type ScreenHandle } from './types';

const HTML = `<div id="m-settings" class="cv" hidden>
      <div class="sect" id="s-input">
        <div class="label">Eingabe</div>
        <div class="row"><span class="rl">Gerät</span><span class="chips" id="c-devs"></span></div>
      </div>
      <div class="sect">
        <div class="label">Anzeige</div>
        <div class="row"><span class="rl">Extras</span><span class="chips" id="c-fx"></span></div>
        <div class="row tipped"><span class="rl">Puristen-Modus</span><span id="h-purist"></span><span class="chips" id="c-purist"></span></div>
      </div>
      <div class="sect">
        <div class="label">Ton</div>
        <div class="row"><span class="rl">Ton</span><span class="chips" id="c-sound"></span></div>
        <div class="row" id="r-vib"><span class="rl">Haptik</span><span class="chips" id="c-vib"></span></div>
        <div class="row" id="r-tj"><span class="rl">Sprung per Touch</span><span class="chips" id="c-tj"></span></div>
      </div>
      <div class="actions">
        <button id="m-settings-back" class="primary">Zurück</button>
      </div>
    </div>`;

const PURIST_HELP = 'Blobby-Volley-Gefühl ohne Meta-Spiel: alle Figuren im Standard-Skin, keine Shop-, Inventar- und Erfolge-Buttons, kein Level, keine Toasts und keine Belohnungskarte. Gilt nur auf diesem Gerät. XP, Gold und Erfolge laufen im Hintergrund weiter und sind nach dem Ausschalten wieder da.';

export const SETTINGS_DEF: ScreenDef = { id: 'm-settings', group: 'menu', primary: 'm-settings-back' };

export interface SettingsHandle extends ScreenHandle { show(from: SettingsFrom): void }

export function mountSettings(root: HTMLElement, ctx: UiContext): SettingsHandle {
  const el = insertCard(root, SETTINGS_DEF.id, HTML);
  const s = ctx.session, a = ctx.actions;
  let settingsFrom: SettingsFrom = 'step1';
  mountHelpTip($('h-purist'), { label: 'Was macht der Puristen-Modus?', text: PURIST_HELP });

  function renderSettings(): void {
    $('m-title').textContent = 'Einstellungen';
    // Eingabegerät des Spielers (Profil): nur wo es eine Wahl gibt – im Lokal-Coop wird es pro Spieler im Match-Setup gesetzt
    $('s-input').style.display = ctx.hasFine && s.profile ? '' : 'none';
    const profile = s.profile;
    if (profile) chips<Device>($('c-devs'), [{ value: 'auto', label: '✱ Alle Geräte' }, { value: 'mouse', label: '🖱 Maus' }, { value: 'wasd', label: '⌨ WASD' }, { value: 'arrows', label: '⌨ ← ↑ →' }, ...touchOptions(ctx)], profile.device, onDevicePick(ctx, ctx.profileActions.setDevice));
    chips($('c-purist'), [{ value: false, label: 'Aus' }, { value: true, label: '✓ An' }], s.purist, v => a.setPurist(v));
    chips($('c-sound'), [{ value: false, label: '🔊 An' }, { value: true, label: '🔇 Aus' }], audio.muted, v => audio.muted = v);
    $('r-vib').style.display = (navigator as Partial<Navigator>).vibrate ? '' : 'none';   // nur wo der Browser Vibration kann
    chips($('c-vib'), [{ value: true, label: '📳 An' }, { value: false, label: 'Aus' }], s.vibration, v => s.vibration = v);
    $('r-tj').style.display = ctx.hasCoarse ? '' : 'none';   // nur auf Geräten mit Touch
    chips<TouchJump>($('c-tj'), [{ value: 'button', label: 'Extra-Taste' }, { value: 'stick', label: 'Stick nach oben' }], s.touchJump, v => { s.touchJump = v; a.saveSettings(); });
    // Mehrfach-Schalter: jeder Chip an/aus
    const fxEl = $('c-fx'); fxEl.innerHTML = '';
    const fx = s.fx;
    for (const [k, label] of [['gimmicks', 'Gimmicks'], ['clouds', 'Wolken'], ['sun', 'Sonne'], ['sea', 'Meer'], ['shadows', 'Schatten'], ['particles', 'Partikel'], ['fps', 'FPS-Anzeige']] as [keyof FxFlags, string][]) {
      const b = document.createElement('button'); b.className = 'chip' + (fx[k] ? ' on' : ''); b.textContent = (fx[k] ? '✓ ' : '') + label;
      b.addEventListener('click', () => { fx[k] = !fx[k]; a.saveSettings(); renderSettings(); }); fxEl.appendChild(b);
    }
  }
  function show(from: SettingsFrom): void {
    settingsFrom = from; ctx.router.show('m-settings'); renderSettings();
  }
  function settingsBack(): void {
    if (ctx.query.phase === 'paused') { ctx.router.show('m-pause'); replay($('m-pause')); }
    else if (settingsFrom === 'step2') { ctx.router.show('m-step2'); ctx.screens.matchSetup.render(); }
    else { ctx.router.show('m-step1'); $('m-title').textContent = 'Wobble Beach'; replay($('m-step1')); }
  }
  $('m-settings-back').addEventListener('click', settingsBack);
  return { el, def: SETTINGS_DEF, render: renderSettings, show };
}
