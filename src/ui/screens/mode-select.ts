import { mountWeeklyEventEntry } from '../components/weekly-event-entry';
import type { WeeklyEventPorts } from '../contracts/weekly-event';
import type { ScreenRegistry, SessionView, UiActions, UiContext } from '../context';
import type { ScreenDef, ScreenRouter } from '../router';
import type { GameMode } from '../../config/rules';
import { PALETTES, paletteFor, type Palette } from '../../data/colors';
import { mkBlob } from '../../sim/blob';
import { visibleFeatures } from '../../profile/features';
import { drawBlob } from '../../render/blob';
import { resolveSkin } from '../../render/skins/registry';
import { $, replay } from '../dom';
import { toast } from '../components/toast';
import { describeLock } from '../components/lock-reason';
import { twoPlayerLock } from '../device-lock';
import { applyI18n } from '../i18n-dom';
import { modeIcon, type ModeIconId } from '../components/mode-icons';
import { insertScreen, type ScreenHandle } from './types';

/** Decorative art: button names remain the translated title and subtitle. */
const picture = (icon: ModeIconId) => `<div class="pic" aria-hidden="true"><canvas width="384" height="296"></canvas><span class="mode-art">${modeIcon(icon)}</span></div>`;

const HTML = `<div id="m-sub" hidden>
    <button class="back btn" id="m-sub-back" data-i18n="menu.back"></button>
    <div class="mode-heading">
      <div class="screentitle head" data-i18n="menu.mode.title"></div>
      <p class="menu-subtitle" id="m-mode-subtitle" data-i18n="menu.mode.subtitle"></p>
    </div>
    <div class="cards">
      <div class="group"><div class="label" data-i18n="menu.mode.single"></div><div class="gcards">
        <button class="modebtn" data-mode="bot">${picture('bot')}<div class="txt"><b data-i18n="menu.mode.bot"></b><small data-i18n="menu.mode.botSub"></small></div></button>
        <button class="modebtn" data-mode="bots">${picture('bots')}<div class="txt"><b data-i18n="menu.mode.bots"></b><small data-i18n="menu.mode.botsSub"></small></div></button>
      </div></div>
      <div class="group"><div class="label" data-i18n="menu.mode.local"></div><div class="gcards">
        <button class="modebtn" data-mode="2p">${picture('2p')}<div class="txt"><b data-i18n="menu.mode.2p"></b><small data-i18n="menu.mode.2pSub"></small></div></button>
        <button class="modebtn" data-mode="tournament">${picture('tournament')}<div class="txt"><b data-i18n="menu.mode.tour"></b><small data-i18n="menu.mode.tourSub"></small></div></button>
      </div></div>
      <div class="group"><div class="label" data-i18n="menu.mode.online"></div><div class="gcards">
        <button class="modebtn" data-mode="online">${picture('online')}<div class="txt"><b data-i18n="menu.mode.onlineMatch"></b><small data-i18n="menu.mode.onlineSub"></small></div></button>
      </div></div>
    </div>
    <span class="sr-only" id="m-sub-2p-reason"></span>
  </div>`;

/** Same body, shading and face as the game, in a fixed scene scaled by CSS with the card. */
function paintPlayers(canvas: HTMLCanvasElement, palettes: readonly Palette[], colorEffects: boolean): void {
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const scale = palettes.length === 4 ? .48 : .78;
  const skin = resolveSkin({ id: 'bumps', parts: [] });
  palettes.forEach((palette, i) => {
    const side = i < palettes.length / 2 ? 0 : 1;
    const blob = mkBlob(0, palette.base, palette.patch, '');
    blob.y = 0;
    ctx.save();
    ctx.scale(2, 2);
    ctx.translate(192 * (i + .5) / palettes.length, 132);
    ctx.scale(scale, scale);
    drawBlob(ctx, blob, side, {
      shadow: null, frame: 0, phase: 'menu', face: 'neutral', palette, skin, colorEffects,
      look: { x: side === 0 ? 100 : -100, y: -70 },
      ball: { x: 0, y: 0, vx: 0, vy: 0, ang: 0, lastHitBy: -1, grounded: false },
    });
    ctx.restore();
  });
}

export const MODE_SELECT_DEF: ScreenDef = {
  id: 'm-sub', group: 'menu',
  primary: root => root.querySelector<HTMLElement>('.modebtn'),
};

export interface ModeSelectHandle extends ScreenHandle {
  /** Apply a setup destination in memory; only explicit user choices persist it. */
  openEvent?(): void;
  select(mode: GameMode, persist?: boolean): boolean;
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface ModeSelectPorts {
  weeklyEvent?: WeeklyEventPorts;
  router: Pick<ScreenRouter, 'show'>;
  actions: Pick<UiActions, 'applyModeDefaults' | 'saveSettings'>;
  screens: Pick<ScreenRegistry, 'matchSetup' | 'onlineLobby' | 'tournamentSetup'>;
  session: SessionView;
  deviceEnv: UiContext['deviceEnv'];
}

/** Moduskarten ("Wie spielst du?"). A mode click opens match setup or tournament setup. */
export function mountModeSelect(root: HTMLElement, ctx: ModeSelectPorts): ModeSelectHandle {
  const el = insertScreen(root, MODE_SELECT_DEF.id, HTML);
  const s = ctx.session;
  const weeklyEvent = ctx.weeklyEvent ? mountWeeklyEventEntry(el.querySelector<HTMLElement>('.cards')!, ctx.weeklyEvent) : null;
  let preparedMode: GameMode | null = null;
  function select(mode: GameMode, persist = false): boolean {
    if (mode === 'online') {   // never a saved mode: the match sets it when it starts
      ctx.router.show('m-online'); ctx.screens.onlineLobby.render(); replay($('m-online'));
      return true;
    }
    if (mode === '2p') { const { locked, reason } = twoPlayerLock(ctx.deviceEnv()); if (locked) { toast(reason!); return false; } }
    const changed = s.mode !== mode || preparedMode !== mode;
    s.mode = mode;
    if (persist) ctx.actions.saveSettings();
    if (mode === 'tournament') {
      const ts = ctx.screens.tournamentSetup;
      ctx.router.show('m-tour');
      if (s.tour.players.length === 0) { if (s.profile) s.tour.players.push(ts.profilePlayer()); ts.addPlayer(persist); if (s.tour.players.length < 2) ts.addPlayer(persist); } else { ts.syncProfiles(); ts.render(); }
      replay($('m-tour'));
      preparedMode = mode;
      return true;
    }
    if (persist || changed) ctx.actions.applyModeDefaults();
    preparedMode = mode;
    ctx.router.show('m-step2'); ctx.screens.matchSetup.render(); replay($('m-step2'));
    return true;
  }
  el.querySelectorAll<HTMLElement>('.modebtn').forEach(b => b.addEventListener('click', () => { select(b.dataset.mode as GameMode, true); }));
  $('m-sub-back').addEventListener('click', () => { ctx.router.show('m-step1'); replay($('m-step1'), true); });
  /** Sperrzustand des 2-Spieler-Buttons bei jedem Öffnen neu auswerten (Tastatur, Rotation, Gamepad). */
  function render(): void {
    weeklyEvent?.render();
    const { Grün: green, Weiß: white } = PALETTES;
    const colorEffects = visibleFeatures(s).skins;
    // Preserve the old cards' profile accent and opponent color, read again on every opening.
    const style = getComputedStyle(document.documentElement);
    const player = paletteFor(style.getPropertyValue('--p').trim());
    const opponent = paletteFor(style.getPropertyValue('--o').trim());
    el.querySelectorAll<HTMLButtonElement>('.modebtn').forEach(card => {
      const mode = card.dataset.mode;
      const palettes = mode === 'tournament' ? [player, green, PALETTES.Pink, PALETTES.Gelb]
        : mode === 'bots' ? [PALETTES.Grau, white]
        : [player, mode === 'bot' ? PALETTES.Grau : opponent];
      paintPlayers(card.querySelector<HTMLCanvasElement>('canvas')!, palettes, colorEffects);
    });
    const b = el.querySelector<HTMLElement>('.modebtn[data-mode="2p"]')!, { locked, reason } = twoPlayerLock(ctx.deviceEnv());
    b.classList.toggle('locked', locked); b.setAttribute('aria-disabled', String(locked));
    if (reason) b.title = reason; else b.removeAttribute('title');
    describeLock(b, $('m-sub-2p-reason'), reason);
  }
  applyI18n(el); render();
  return { el, def: MODE_SELECT_DEF, render, select, openEvent: () => weeklyEvent?.open() };
}
