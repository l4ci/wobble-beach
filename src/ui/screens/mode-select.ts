import type { UiContext } from '../context';
import type { ScreenDef } from '../router';
import type { GameMode } from '../../config/rules';
import { $, replay } from '../dom';
import { toast } from '../components/toast';
import { twoPlayerLock } from '../device-lock';
import { applyI18n } from '../i18n-dom';
import { insertScreen, type ScreenHandle } from './types';

const HTML = `<div id="m-sub" hidden>
    <button class="back btn" id="m-sub-back" data-i18n="menu.back"></button>
    <div class="mode-heading">
      <div class="screentitle head" data-i18n="menu.mode.title"></div>
      <p class="menu-subtitle" id="m-mode-subtitle" data-i18n="menu.mode.subtitle"></p>
    </div>
    <div class="cards">
      <div class="group"><div class="label" data-i18n="menu.mode.single"></div><div class="gcards">
        <button class="modebtn" data-mode="bot"><div class="pic"><div class="blob" style="left:18%;background:var(--p)"></div><div class="blob" style="right:18%;background:#8e9aa8"></div></div><div class="txt"><b data-i18n="menu.mode.bot"></b><small data-i18n="menu.mode.botSub"></small></div></button>
        <button class="modebtn" data-mode="bots"><div class="pic"><div class="blob" style="left:18%;background:#8e9aa8"></div><div class="blob" style="right:18%;background:#c9ced4"></div></div><div class="txt"><b data-i18n="menu.mode.bots"></b><small data-i18n="menu.mode.botsSub"></small></div></button>
      </div></div>
      <div class="group"><div class="label" data-i18n="menu.mode.local"></div><div class="gcards">
        <button class="modebtn" data-mode="2p"><div class="pic"><div class="blob" style="left:18%;background:var(--p)"></div><div class="blob" style="right:18%;background:var(--o)"></div></div><div class="txt"><b data-i18n="menu.mode.2p"></b><small data-i18n="menu.mode.2pSub"></small></div></button>
        <button class="modebtn" data-mode="tournament"><div class="pic"><div class="blob" style="left:8%;background:var(--p);width:18%"></div><div class="blob" style="left:34%;background:#2ecc71;width:18%"></div><div class="blob" style="left:60%;background:#ff4fa3;width:18%"></div><div class="blob" style="left:82%;background:#ffd21f;width:18%"></div></div><div class="txt"><b data-i18n="menu.mode.tour"></b><small data-i18n="menu.mode.tourSub"></small></div></button>
      </div></div>
      <div class="group"><div class="label" data-i18n="menu.mode.online"></div><div class="gcards">
        <button class="modebtn" data-mode="online"><div class="pic"><div class="blob" style="left:18%;background:var(--p)"></div><div class="blob" style="right:18%;background:var(--o)"></div></div><div class="txt"><b data-i18n="menu.mode.onlineMatch"></b><small data-i18n="menu.mode.onlineSub"></small></div></button>
      </div></div>
    </div>
  </div>`;

export const MODE_SELECT_DEF: ScreenDef = {
  id: 'm-sub', group: 'menu',
  primary: root => root.querySelector<HTMLElement>('.modebtn'),
};

/** Moduskarten ("Wie spielst du?"). A mode click opens match setup or tournament setup. */
export function mountModeSelect(root: HTMLElement, ctx: UiContext): ScreenHandle {
  const el = insertScreen(root, MODE_SELECT_DEF.id, HTML);
  const s = ctx.session;
  el.querySelectorAll<HTMLElement>('.modebtn').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.mode === 'online') {   // never a saved mode: the match sets it when it starts
      ctx.router.show('m-online'); ctx.screens.onlineLobby.render(); replay($('m-online'));
      return;
    }
    const mode = b.dataset.mode as GameMode;
    if (mode === '2p') { const { locked, reason } = twoPlayerLock(ctx.deviceEnv()); if (locked) { toast(reason!); return; } }
    s.mode = mode; ctx.actions.saveSettings();
    if (mode === 'tournament') {
      const ts = ctx.screens.tournamentSetup;
      ctx.router.show('m-tour');
      if (s.tour.players.length === 0) { if (s.profile) s.tour.players.push(ts.profilePlayer()); ts.addPlayer(); if (s.tour.players.length < 2) ts.addPlayer(); } else { ts.syncProfiles(); ts.render(); }
      replay($('m-tour'));
      return;
    }
    ctx.actions.applyModeDefaults();
    ctx.router.show('m-step2'); ctx.screens.matchSetup.render(); replay($('m-step2'));
  }));
  $('m-sub-back').addEventListener('click', () => { ctx.router.show('m-step1'); replay($('m-step1'), true); });
  /** Sperrzustand des 2-Spieler-Buttons bei jedem Öffnen neu auswerten (Tastatur, Rotation, Gamepad). */
  function render(): void {
    const b = el.querySelector<HTMLElement>('.modebtn[data-mode="2p"]')!, { locked, reason } = twoPlayerLock(ctx.deviceEnv());
    b.classList.toggle('locked', locked); b.setAttribute('aria-disabled', String(locked));
    if (reason) b.title = reason; else b.removeAttribute('title');
  }
  applyI18n(el); render();
  return { el, def: MODE_SELECT_DEF, render };
}
