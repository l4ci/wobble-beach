import type { UiContext } from '../context';
import type { ScreenDef } from '../router';
import { $ } from '../dom';
import { toast } from '../components/toast';
import { twoPlayerLock } from '../device-lock';
import { insertScreen, type ScreenHandle } from './types';
import type { Profile } from '../../config/types';
import { t } from '../../i18n';
import { applyI18n } from '../i18n-dom';
import { LOGO_HTML, bindLogoSpin } from '../components/logo';
import { gameSounds } from '../../audio/game-sounds';
import { audioCtx } from '../../audio/context';

/** Zustand der Inventar-Kachel: ohne aktives Profil gesperrt, mit Hinweis im Tooltip (#21 AC-2). */
export function inventoryTile(profile: Profile | null): { locked: boolean; title: string } {
  const locked = !profile;
  return { locked, title: locked ? t('menu.main.inventoryLockedTitle') : t('menu.main.inventory') };
}

const HTML = `<div id="m-brand" hidden>
    <div class="menu-brand fly">
      ${LOGO_HTML}
      <p class="menu-subtitle" id="m-main-tagline"></p>
    </div>
  </div>
  <div id="m-step1" hidden>
    <div class="stack">
      <button class="pfpill fly" id="m-profile1"><i></i><span data-i18n="menu.main.profile"></span></button>
      <button class="play fly" id="m-playbig" data-i18n="menu.main.play"></button>
      <div class="sub fly d1">
        <button data-quick="bot"><span data-i18n="menu.main.quickBot"></span></button>
        <button data-quick="2p"><span data-i18n="menu.main.quick2p"></span></button>
        <button data-quick="tournament"><span data-i18n="menu.main.quickTour"></span></button>
        <button data-quick="online"><span data-i18n="menu.main.online"></span></button>
      </div>
      <div class="sub fly d1">
        <button id="m-wardrobe" class="wardrobe"><span data-i18n="menu.main.wardrobe"></span></button>
      </div>
    </div>
    <button class="credlink" id="m-credits1" data-i18n="menu.main.credits"></button>
    <div class="dock fly d2">
      <button id="m-admin1" hidden data-i18n-title="admin.title" data-i18n-aria-label="admin.title"><svg class="dock-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="ic-fill" style="fill:var(--o)" d="M4 12h4v8H4zM10 4h4v16h-4zM16 8h4v12h-4z"/><path d="M4 20V12h4v8M10 20V4h4v16M16 20V8h4v12"/></svg></button>
      <button id="m-inv1" data-i18n-aria-label="menu.main.inventory"><svg class="dock-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="ic-fill" style="fill:#ff7a1a" d="M6 8Q6 6 9 6h6q3 0 3 2l1 11q0 2-2 2H7q-2 0-2-2z"/><path d="M8 7V5a4 4 0 0 1 8 0v2M6 8Q6 6 9 6h6q3 0 3 2l1 11q0 2-2 2H7q-2 0-2-2z"/><path d="M8 13h8v5H8zM9 9h6"/></svg></button>
      <button id="m-shop1" hidden data-i18n-title="menu.main.shop" data-i18n-aria-label="menu.main.shop"><svg class="dock-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="ic-fill" style="fill:#2ecc71" d="M5 7h14l1 14H4z"/><path d="M5 7h14l1 14H4zM8 9V6a4 4 0 0 1 8 0v3"/><path d="m9 14 2 2 4-4"/></svg></button>
      <button id="m-replays1" data-i18n-title="menu.main.replays" data-i18n-aria-label="menu.main.replays"><svg class="dock-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect class="ic-fill" style="fill:var(--o)" x="3" y="3" width="18" height="18" rx="3"/><path d="m10 8 6 4-6 4zM3 7h4M3 12h4M3 17h4M17 7h4M17 12h4M17 17h4"/></svg></button>
      <button id="m-ach1" data-i18n-title="menu.main.achievements" data-i18n-aria-label="menu.main.achievements"><svg class="dock-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="ic-fill" style="fill:var(--sun)" d="M7 3h10v6a5 5 0 0 1-10 0z"/><path d="M7 3h10v6a5 5 0 0 1-10 0zM7 5H3v3q0 4 5 4M17 5h4v3q0 4-5 4M12 14v5M8 21h8M9 19h6"/></svg></button>
      <button id="m-account1" hidden data-i18n-title="account.title" data-i18n-aria-label="account.title"><svg class="dock-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle class="ic-fill" style="fill:#e63946" cx="12" cy="8" r="4"/><path class="ic-fill" style="fill:#e63946" d="M4 21v-2a8 8 0 0 1 16 0v2z"/></svg></button>
      <div class="account-nudge-live" aria-live="polite" aria-atomic="true"><button id="m-account-nudge" hidden></button></div>
    </div>
  </div>`;

export const MAIN_MENU_DEF: ScreenDef = { id: 'm-step1', group: 'menu', primary: 'm-playbig' };

/** Hauptmenü (frei über der Szene). The profile pill is refreshed by app.js (updateProfileButton). */
export function mountMainMenu(root: HTMLElement, ctx: UiContext): ScreenHandle {
  const el = insertScreen(root, MAIN_MENU_DEF.id, HTML);
  // Ton wie die Ballberührung im Match (Stumm gilt). Touch aktiviert die Seite erst beim Loslassen:
  // der Thump liegt dann auf einem noch ruhenden Kontext, audioCtx() beim Loslassen setzt ihn fort.
  bindLogoSpin($('m-brand'), () => gameSounds.hitSound(0, false), () => { audioCtx(); });
  const nudge = $('m-account-nudge'), accountButton = $('m-account1');
  let nudgeTimer: ReturnType<typeof setTimeout> | undefined;
  function dismissNudge(): void {
    if (nudge.hidden) return;
    nudge.hidden = true;
    clearTimeout(nudgeTimer); nudgeTimer = undefined;
    document.removeEventListener('pointerdown', onPointer, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKey, true);
    if (document.activeElement === nudge) accountButton.focus();
  }
  function onPointer(e: PointerEvent): void { if (!nudge.contains(e.target as Node)) dismissNudge(); }
  function onClick(e: MouseEvent): void { if (!nudge.contains(e.target as Node)) dismissNudge(); }
  function onKey(e: KeyboardEvent): void {
    // Keep native Tab traversal and activation reachable; all other keyboard interaction dismisses.
    if (['Tab', 'Shift', 'Alt', 'Control', 'Meta'].includes(e.key)) return;
    if (e.target === nudge && (e.key === 'Enter' || e.key === ' ')) return;
    dismissNudge();
  }
  nudge.addEventListener('click', () => {
    dismissNudge();
    if (ctx.account?.view.enabled && !ctx.account.view.session) ctx.account.open();
  });
  // The router also hides panels without rendering them (hide/hideAll); closing the menu hides its container.
  if (ctx.accountNudge) {
    const visibility = new MutationObserver(() => render());
    visibility.observe(el, { attributes: true, attributeFilter: ['hidden'] });
    visibility.observe(root, { attributes: true, attributeFilter: ['hidden', 'class'] });
  }

  // Keep the message identity for this mounted page, including language/settings rerenders.
  const taglines = ['menu.main.tagline.lan', 'menu.main.tagline.free', 'menu.main.tagline.again', 'menu.main.tagline.gg'] as const;
  $('m-main-tagline').dataset.i18n = taglines[Math.floor(Math.random() * taglines.length)];
  $('m-playbig').addEventListener('click', () => { ctx.screens.modeSelect.render(); ctx.router.show('m-sub'); });
  el.querySelectorAll<HTMLElement>('.sub [data-quick]').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.quick === '2p') { const { locked, reason } = twoPlayerLock(ctx.deviceEnv()); if (locked) { toast(reason!); return; } }
    const card = document.querySelector<HTMLElement>(`.modebtn[data-mode="${b.dataset.quick}"]`); if (card) card.click();
  }));
  $('m-shop1').addEventListener('click', () => ctx.actions.openShop());
  $('m-replays1').addEventListener('click', () => ctx.actions.openReplays());
  $('m-ach1').addEventListener('click', () => ctx.actions.showProfile('step1', 'ach'));
  $('m-profile1').addEventListener('click', () => ctx.actions.showProfile('step1'));
  $('m-admin1').addEventListener('click', () => { if (ctx.admin?.view.allowed) ctx.admin?.open(); });
  $('m-account1').addEventListener('click', () => { if (ctx.account?.view.enabled) ctx.account.open(); });
  $('m-credits1').addEventListener('click', () => ctx.actions.openCredits());
  /** Ohne aktives Profil ist die Kachel gesperrt (Klick zeigt nur den Hinweis). */
  function render(): void {
    $('m-admin1').hidden = !ctx.admin?.view.allowed;
    const { locked, title } = inventoryTile(ctx.session.profile);
    for (const b of [$('m-inv1'), $('m-wardrobe')]) {
      b.classList.toggle('locked', locked); b.setAttribute('aria-disabled', String(locked));
      b.title = title;
    }
    const q = el.querySelector<HTMLElement>('.sub [data-quick="2p"]')!, lock = twoPlayerLock(ctx.deviceEnv());
    q.classList.toggle('locked', lock.locked); q.setAttribute('aria-disabled', String(lock.locked));
    if (lock.reason) q.title = lock.reason; else q.removeAttribute('title');
    const f = ctx.query.features;   // Puristen-Modus: Dock ohne Inventar, Replays und Erfolge
    const account = $('m-account1'), enabled = !!ctx.account?.view.enabled, signedIn = !!ctx.account?.view.session;
    account.hidden = !enabled;
    account.classList.toggle('account-signed-in', enabled && signedIn);
    account.classList.toggle('account-signed-out', enabled && !signedIn && f.accountNudges);
    const accountLabel = signedIn ? 'account.dock.signedIn' : 'account.dock.signedOut';
    account.dataset.i18nAriaLabel = accountLabel;
    account.setAttribute('aria-label', t(accountLabel));
    account.title = t('account.title');
    const mayNudge = enabled && !signedIn && f.accountNudges && !el.closest('[hidden], .hidden') && ctx.query.phase === 'menu' && ctx.query.menuMode === 'start';
    if (!mayNudge) dismissNudge();
    else if (nudge.hidden && ctx.accountNudge?.due) {
      nudge.hidden = false;
      nudge.textContent = t('menu.main.accountNudge.saveProgress');
      ctx.accountNudge.shown();
      nudgeTimer = setTimeout(dismissNudge, 6000);
      document.addEventListener('pointerdown', onPointer, true);
      document.addEventListener('click', onClick, true);
      document.addEventListener('keydown', onKey, true);
    } else if (!nudge.hidden && nudge.textContent !== t('menu.main.accountNudge.saveProgress')) nudge.textContent = t('menu.main.accountNudge.saveProgress');
    // Der separate Shop bleibt bis zur Überarbeitung verborgen (#243), unabhängig von den Features.
    for (const [id, on] of [['m-inv1', f.inventory], ['m-wardrobe', f.inventory], ['m-replays1', f.replays], ['m-ach1', f.achievements]] as const) $(id).style.display = on ? '' : 'none';
  }
  function openWardrobe(): void {
    if (!ctx.session.profile) { toast(t('menu.main.inventoryLockedToast')); return; }
    ctx.actions.openInventory();
  }
  $('m-inv1').addEventListener('click', openWardrobe);
  $('m-wardrobe').addEventListener('click', openWardrobe);
  applyI18n(el); applyI18n($('m-brand')); render();
  const handle: ScreenHandle = { el, def: MAIN_MENU_DEF, render };
  return handle;
}
