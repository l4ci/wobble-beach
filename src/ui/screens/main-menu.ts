import type { UiContext } from '../context';
import type { ScreenDef } from '../router';
import { $ } from '../dom';
import { toast } from '../components/toast';
import { twoPlayerLock } from '../device-lock';
import { insertScreen, type ScreenHandle } from './types';
import type { Profile } from '../../config/types';
import { t } from '../../i18n';
import { applyI18n } from '../i18n-dom';

/** Zustand der Inventar-Kachel: ohne aktives Profil gesperrt, mit Hinweis im Tooltip (#21 AC-2). */
export function inventoryTile(profile: Profile | null): { locked: boolean; title: string } {
  const locked = !profile;
  return { locked, title: locked ? t('menu.main.inventoryLockedTitle') : t('menu.main.inventory') };
}

const HTML = `<div id="m-step1">
    <div class="logo head fly">Wobble<br>Beach<small data-i18n="menu.main.tagline"></small></div>
    <div class="stack">
      <button class="pfpill fly" id="m-profile1"><i></i><span data-i18n="menu.main.profile"></span></button>
      <button class="play fly" id="m-playbig" data-i18n="menu.main.play"></button>
      <div class="sub fly d1">
        <button data-quick="bot"><span data-i18n="menu.main.quickBot"></span></button>
        <button data-quick="2p"><span data-i18n="menu.main.quick2p"></span></button>
        <button data-quick="tournament"><span data-i18n="menu.main.quickTour"></span></button>
        <button data-quick="online"><span data-i18n="menu.main.online"></span></button>
      </div>
    </div>
    <button class="credlink" id="m-credits1" data-i18n="menu.main.credits"></button>
    <div class="dock fly d2">
      <button id="m-settings1" data-i18n-title="menu.main.settings"><svg class="gear" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M12 2.5l1.6 2.6 3-.6 1 2.9 2.9 1-.6 3L22.5 12l-2.6 1.6.6 3-2.9 1-1 2.9-3-.6L12 21.5l-1.6-2.6-3 .6-1-2.9-2.9-1 .6-3L1.5 12l2.6-1.6-.6-3 2.9-1 1-2.9 3 .6z" fill="#ffd21f" stroke="#1d2340" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="12" r="3.2" fill="#fff" stroke="#1d2340" stroke-width="2"/></svg></button>
      <button id="m-inv1">🎒</button>
      <button id="m-shop1" hidden data-i18n-title="menu.main.shop">🛍️</button>
      <button id="m-ach1" data-i18n-title="menu.main.achievements">🏆</button>
    </div>
  </div>`;

export const MAIN_MENU_DEF: ScreenDef = { id: 'm-step1', group: 'menu', primary: 'm-playbig' };

/** Hauptmenü (frei über der Szene). The profile pill is refreshed by app.js (updateProfileButton). */
export function mountMainMenu(root: HTMLElement, ctx: UiContext): ScreenHandle {
  const el = insertScreen(root, MAIN_MENU_DEF.id, HTML);
  $('m-playbig').addEventListener('click', () => { ctx.screens.modeSelect.render(); ctx.router.show('m-sub'); });
  el.querySelectorAll<HTMLElement>('.sub [data-quick]').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.quick === '2p') { const { locked, reason } = twoPlayerLock(ctx.deviceEnv()); if (locked) { toast(reason!); return; } }
    const card = document.querySelector<HTMLElement>(`.modebtn[data-mode="${b.dataset.quick}"]`); if (card) card.click();
  }));
  $('m-shop1').addEventListener('click', () => ctx.actions.openShop());
  $('m-ach1').addEventListener('click', () => ctx.actions.showProfile('step1', 'ach'));
  $('m-profile1').addEventListener('click', () => ctx.actions.showProfile('step1'));
  $('m-settings1').addEventListener('click', () => ctx.actions.showSettings('step1'));
  $('m-credits1').addEventListener('click', () => ctx.actions.openCredits());
  /** Ohne aktives Profil ist die Kachel gesperrt (Klick zeigt nur den Hinweis). */
  function render(): void {
    const { locked, title } = inventoryTile(ctx.session.profile), b = $('m-inv1');
    b.classList.toggle('locked', locked); b.setAttribute('aria-disabled', String(locked));
    b.title = title;
    const q = el.querySelector<HTMLElement>('.sub [data-quick="2p"]')!, lock = twoPlayerLock(ctx.deviceEnv());
    q.classList.toggle('locked', lock.locked); q.setAttribute('aria-disabled', String(lock.locked));
    if (lock.reason) q.title = lock.reason; else q.removeAttribute('title');
    const f = ctx.query.features;   // Puristen-Modus: Dock ohne Inventar und Erfolge
    // Der separate Shop bleibt bis zur Überarbeitung verborgen (#243), unabhängig von den Features.
    for (const [id, on] of [['m-inv1', f.inventory], ['m-ach1', f.achievements]] as const) $(id).style.display = on ? '' : 'none';
  }
  $('m-inv1').addEventListener('click', () => {
    if (!ctx.session.profile) { toast(t('menu.main.inventoryLockedToast')); return; }
    ctx.actions.openInventory();
  });
  applyI18n(el); render();
  const handle: ScreenHandle = { el, def: MAIN_MENU_DEF, render };
  return handle;
}
