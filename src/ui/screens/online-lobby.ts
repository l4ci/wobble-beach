import type { UiContext } from '../context';
import type { ScreenDef } from '../router';
import { CUSTOM_CHOICES as CC, CUSTOM_DEFAULT, type RuleInputs } from '../../config/rules';
import { DEUCE_MARGIN } from '../../config/constants';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '../../config/net';
import { $, replay } from '../dom';
import { chips } from '../components/chips';
import { insertScreen, type ScreenHandle } from './types';

const HTML = `<div id="m-online" hidden>
    <button class="back btn" id="ol-back">← Zurück</button>
    <div class="screentitle head">Online</div>
    <div class="olwrap fly d1">
      <div class="olcard" id="ol-create-card">
        <div class="label">Raum erstellen</div>
        <div class="row"><span class="rl">Tempo</span><span class="chips" id="ol-speed"></span></div>
        <div class="row"><span class="rl">Sätze</span><span class="chips" id="ol-sets"></span></div>
        <div class="row"><span class="rl">Regeln</span><span class="chips" id="ol-rules"></span></div>
        <div id="ol-custom"></div>
        <button class="go" id="ol-create">RAUM ERSTELLEN</button>
      </div>
      <div class="olcard" id="ol-join-card">
        <div class="label">Code eingeben</div>
        <input id="ol-code" maxlength="${ROOM_CODE_LENGTH}" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD" aria-label="Raum-Code">
        <button class="go" id="ol-join" disabled>BEITRETEN</button>
      </div>
    </div>
  </div>`;

export const ONLINE_LOBBY_DEF: ScreenDef = { id: 'm-online', group: 'menu', primary: 'ol-create' };

/** Turns what was typed into a room code: upper case, only characters the server hands out, at most `ROOM_CODE_LENGTH`. */
export function normalizeCode(raw: string): string {
  return [...raw.toUpperCase()].filter(ch => ROOM_CODE_ALPHABET.includes(ch)).slice(0, ROOM_CODE_LENGTH).join('');
}
export const isCompleteCode = (code: string): boolean => code.length === ROOM_CODE_LENGTH && normalizeCode(code) === code;

const labeled = <T extends number | boolean>(values: readonly T[], labels: readonly string[]) => values.map((value, i) => ({ value, label: labels[i] }));

/** Lobby ("Online"): the host's rules block and the code field. The rule draft is local to the screen (D28). */
export function mountOnlineLobby(root: HTMLElement, ctx: UiContext): ScreenHandle {
  const el = insertScreen(root, ONLINE_LOBBY_DEF.id, HTML);
  const rules: RuleInputs = { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } };
  const code = $('ol-code') as HTMLInputElement, join = $('ol-join') as HTMLButtonElement;
  const custom = rules.custom;

  function render(): void {
    chips($('ol-speed'), [{ value: false, label: 'Normal · bis 15' }, { value: true, label: '⚡ Turbo · bis 10' }], rules.turbo, v => { rules.turbo = v; });
    chips($('ol-sets'), [{ value: 1, label: '1 Satz' }, { value: 3, label: 'Best of 3' }], rules.setsMode, v => { rules.setsMode = v; });
    chips($('ol-rules'), [{ value: false, label: 'Standard' }, { value: true, label: '🛠 Eigener Modus' }], custom.on, v => { custom.on = v; });
    $('ol-speed').parentElement!.hidden = $('ol-sets').parentElement!.hidden = custom.on;
    const box = $('ol-custom');
    box.hidden = !custom.on;
    if (!custom.on) { box.replaceChildren(); return; }
    const rows: [string, readonly { value: number | boolean; label: string }[], keyof typeof custom][] = [
      ['Tempo', labeled(CC.speed, ['🐢 Langsam', 'Normal', '⚡ Turbo', '🚀 Hyper']), 'speed'],
      ['Sätze', labeled(CC.sets, ['1 Satz', 'Best of 3', 'Best of 5']), 'sets'],
      ['Punkte', CC.points.map(n => ({ value: n, label: 'bis ' + n })), 'points'],
      ['Vorsprung', labeled(CC.deuce, [`${DEUCE_MARGIN} Punkte Abstand`, 'Egal']), 'deuce'],
      ['Schwerkraft', labeled(CC.gravity, ['Normal', '🌙 Mond', '🪐 Jupiter']), 'gravity'],
      ['Ballgröße', labeled(CC.ball, ['Normal', '🏀 Riesig', '🫧 Mini']), 'ball'],
      ['Berührungen', labeled(CC.touches, ['1', '2', '3', '∞']), 'touches'],
    ];
    box.replaceChildren();
    for (const [label, options, key] of rows) {
      const row = document.createElement('div'); row.className = 'row';
      const rl = document.createElement('span'); rl.className = 'rl'; rl.textContent = label;
      const cs = document.createElement('span'); cs.className = 'chips';
      row.append(rl, cs); box.append(row);
      chips(cs, options, custom[key], v => { (custom as unknown as Record<string, unknown>)[key] = v; });
    }
  }

  const sync = (): void => { code.value = normalizeCode(code.value); join.disabled = !isCompleteCode(code.value); };
  code.addEventListener('input', sync);
  code.addEventListener('keydown', e => { if (e.key === 'Enter' && !join.disabled) join.click(); });
  const showStatus = (): void => { ctx.router.show('m-online-status'); ctx.screens.onlineStatus.render(); replay($('m-online-status')); };
  $('ol-create').addEventListener('click', () => {
    ctx.actions.online.host({ ...rules, custom: { ...custom } });
    showStatus();
  });
  join.addEventListener('click', () => {
    if (!isCompleteCode(code.value)) return;
    ctx.actions.online.join(code.value);
    showStatus();
  });
  $('ol-back').addEventListener('click', () => { ctx.router.show('m-sub'); replay($('m-sub')); });
  render();
  return { el, def: ONLINE_LOBBY_DEF, render: () => { render(); sync(); } };
}
