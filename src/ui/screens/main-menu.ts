import { mountQuestPanel, questSummary, questOpenCount } from '../components/quests';
import { QUEST_CHECK } from '../components/quest-icons';
import { modeIcon } from '../components/mode-icons';
import { mountIconTooltip } from '../components/icon-tooltip';
import type { AccountUi } from '../contracts/account';
import type { AdminUi } from '../contracts/admin';
import type { ScreenRegistry, SessionQuery, SessionView, UiActions, UiContext } from '../context';
import type { ScreenDef, ScreenRouter } from '../router';
import { $, closestTarget } from '../dom';
import { toast } from '../components/toast';
import { describeLock } from '../components/lock-reason';
import { twoPlayerLock } from '../device-lock';
import { insertScreen, type ScreenHandle } from './types';
import type { Profile } from '../../config/types';
import { getLang, t } from '../../i18n';
import { applyI18n } from '../i18n-dom';
import { LOGO_CLICK_GOAL, LOGO_HTML, bindLogoSpin, createClickCounter } from '../components/logo';
import { gameSounds } from '../../audio/game-sounds';
import { audioCtx } from '../../audio/context';
import { NEWS, newestFirst, unreadCount } from '../../data/news';
import { newsDate } from '../news-format';
import { escapeHtml as esc } from '@wobble/shared/text';

/** Entries shown in the desktop panel; older ones are reached through prev/next in the overlay (#509). */
const PANEL_ENTRIES = 3;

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
      <div class="pfpill-wrap fly">
        <button class="pfpill" id="m-profile1"><i></i><span data-i18n="menu.main.profile"></span></button>
        <div class="account-nudge-live" aria-live="polite" aria-atomic="true"><button id="m-account-nudge" hidden></button></div>
        <button id="m-quests" type="button" hidden><span id="m-quests-badge" hidden aria-hidden="true"></span></button>
      </div>
      <button class="play fly" id="m-playbig" data-i18n="menu.main.play"></button>
      <div class="sub fly d1">
        <button data-quick="bot">${modeIcon('bot')}<span data-i18n="menu.main.quickBot"></span></button>
        <button data-quick="2p">${modeIcon('2p')}<span data-i18n="menu.main.quick2p"></span></button>
        <button data-quick="tournament">${modeIcon('tournament')}<span data-i18n="menu.main.quickTour"></span></button>
        <button data-quick="online">${modeIcon('online')}<span data-i18n="menu.main.online"></span></button>
      </div>
      <button class="play-link fly d1" id="m-wardrobe" data-i18n="menu.main.wardrobe"></button>
    </div>
    <section id="m-quest-card" hidden></section>
    <button class="credlink" id="m-credits1" data-i18n="menu.main.credits"></button>
    <div class="dock fly d2">
      <button id="m-admin1" hidden data-i18n-aria-label="admin.title"><svg class="dock-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="ic-fill" style="fill:var(--o)" d="M4 12h4v8H4zM10 4h4v16h-4zM16 8h4v12h-4z"/><path d="M4 20V12h4v8M10 20V4h4v16M16 20V8h4v12"/></svg></button>
      <button id="m-inv1" data-i18n-aria-label="menu.main.inventory"><svg class="dock-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="ic-fill" style="fill:#ff7a1a" d="M6 8Q6 6 9 6h6q3 0 3 2l1 11q0 2-2 2H7q-2 0-2-2z"/><path d="M8 7V5a4 4 0 0 1 8 0v2M6 8Q6 6 9 6h6q3 0 3 2l1 11q0 2-2 2H7q-2 0-2-2z"/><path d="M8 13h8v5H8zM9 9h6"/></svg></button>
      <button id="m-shop1" hidden data-i18n-aria-label="menu.main.shop"><svg class="dock-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="ic-fill" style="fill:#2ecc71" d="M5 7h14l1 14H4z"/><path d="M5 7h14l1 14H4zM8 9V6a4 4 0 0 1 8 0v3"/><path d="m9 14 2 2 4-4"/></svg></button>
      <button id="m-replays1" data-i18n-aria-label="menu.main.replays"><svg class="dock-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect class="ic-fill" style="fill:var(--o)" x="3" y="3" width="18" height="18" rx="3"/><path d="m10 8 6 4-6 4zM3 7h4M3 12h4M3 17h4M17 7h4M17 12h4M17 17h4"/></svg></button>
      <button id="m-ach1" data-i18n-aria-label="menu.main.achievements"><svg class="dock-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="ic-fill" style="fill:var(--sun)" d="M7 3h10v6a5 5 0 0 1-10 0z"/><path d="M7 3h10v6a5 5 0 0 1-10 0zM7 5H3v3q0 4 5 4M17 5h4v3q0 4-5 4M12 14v5M8 21h8M9 19h6"/></svg></button>
    </div>
    <section class="news-panel fly d2" id="m-news-panel" aria-labelledby="m-news-heading">
      <h2 class="news-heading" id="m-news-heading"><span data-i18n="menu.news.title"></span><span class="news-badge news-badge-inline" id="m-news-heading-badge" aria-hidden="true" hidden></span></h2>
      <ul class="news-list" id="m-news-list"></ul>
    </section>
    <button class="news-icon fly d2" id="m-news-icon"><svg class="dock-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="ic-fill" style="fill:var(--sun)" d="M4 5h13v14H6a2 2 0 0 1-2-2z"/><path d="M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M7 9h7M7 12h7M7 15h4"/></svg><span class="news-badge" id="m-news-badge" aria-hidden="true" hidden></span></button>
    <span class="sr-only" id="m-wardrobe-reason"></span><span class="sr-only" id="m-inv1-reason"></span>
  </div>`;

export const MAIN_TAGLINES = [
  'menu.main.tagline.lan',
  'menu.main.tagline.free',
  'menu.main.tagline.again',
  'menu.main.tagline.gg',
  'menu.main.tagline.set',
  'menu.main.tagline.ball',
  'menu.main.tagline.wind',
  'menu.main.tagline.lag',
  'menu.main.tagline.controller',
  'menu.main.tagline.skill',
  'menu.main.tagline.sport',
  'menu.main.tagline.grass',
  'menu.main.tagline.sunscreen',
  'menu.main.tagline.sand',
  'menu.main.tagline.boss',
  'menu.main.tagline.abs',
] as const;

export const MAIN_MENU_DEF: ScreenDef = { id: 'm-step1', group: 'menu', primary: 'm-playbig' };

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface MainMenuPorts {
  router: Pick<ScreenRouter, 'show'>;
  actions: Pick<UiActions, 'secret' | 'openCredits' | 'openInventory' | 'openNews' | 'openReplays' | 'openShop' | 'showProfile' | 'showStats' | 'showQuests'>;
  query: Pick<SessionQuery, 'features' | 'menuMode' | 'phase' | 'profileAt'>;
  screens: Pick<ScreenRegistry, 'modeSelect'>;
  session: Pick<SessionView, 'newsRead' | 'profile' | 'profiles'>;
  quests?: UiContext['quests'];
  account?: AccountUi;
  accountNudge?: UiContext['accountNudge'];
  admin?: AdminUi;
  deviceEnv: UiContext['deviceEnv'];
}

/** Hauptmenü (frei über der Szene). The profile pill is refreshed by app.js (updateProfileButton). */
export function mountMainMenu(root: HTMLElement, ctx: MainMenuPorts): ScreenHandle {
  const el = insertScreen(root, MAIN_MENU_DEF.id, HTML);
  let questPanel: ReturnType<typeof mountQuestPanel> | null = null;
  let questTriggerHtml = '';
  function renderQuests(): void {
    const trigger = $('m-quests'), card = $('m-quest-card');
    trigger.hidden = card.hidden = !ctx.query.features.quests;
    if (ctx.query.features.quests) {
      questPanel ??= mountQuestPanel(card, ctx, { profileId: () => ctx.session.profile?.id ?? null });
      questPanel.render();
      const view = ctx.session.profile ? ctx.quests?.view(ctx.session.profile.id) : undefined;
      const open = questOpenCount(view?.state ?? null);
      const summary = open === null ? t('quests.title') : `${questSummary(view?.state ?? null, view?.pendingReceiptIds ?? [])} · ${open === 0 ? t('quests.allDone') : t('quests.openCount', { n: open })}`;
      trigger.setAttribute('aria-label', summary);
      const html = `<svg class="dock-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9 5h11M9 12h11M9 19h11M3 5l1 1 2-2M3 12l1 1 2-2M3 19l1 1 2-2"/></svg><span class="quest-trigger-label">${esc(summary)}</span><span id="m-quests-badge" aria-hidden="true"${open === null ? ' hidden' : open === 0 ? ' class="done"' : ''}>${open === 0 ? QUEST_CHECK : open}</span>`;
      if (questTriggerHtml !== html) {
        trigger.innerHTML = html;
        questTriggerHtml = html;
      }
    }
  }
  $('m-quests').addEventListener('click', () => ctx.actions.showQuests('menu', $('m-quests')));
  ctx.quests?.subscribe(() => renderQuests());

  const tooltips = (['m-admin1', 'm-inv1', 'm-shop1', 'm-replays1', 'm-ach1', 'm-news-icon'] as const).map(id =>
    mountIconTooltip($(id), {
      enabled: () => !el.hidden && !root.hidden && !root.classList.contains('hidden'),
      text: () => id === 'm-inv1' ? inventoryTile(ctx.session.profile).title : t(({
        'm-admin1': 'admin.title', 'm-inv1': 'menu.main.inventory', 'm-shop1': 'menu.main.shop',
        'm-replays1': 'menu.main.replays', 'm-ach1': 'menu.main.achievements', 'm-news-icon': 'menu.news.icon',
      } as const)[id]),
    }));
  // Ton wie die Ballberührung im Match (Stumm gilt). Touch aktiviert die Seite erst beim Loslassen:
  // der Thump liegt dann auf einem noch ruhenden Kontext, audioCtx() beim Loslassen setzt ihn fort.
  // Versteckter Erfolg: 12 Klicks auf den Ball in einem Besuch des Menüs (Verlassen setzt den Zähler zurück).
  const logoClicks = createClickCounter(LOGO_CLICK_GOAL, () => ctx.actions.secret('logoball'));
  bindLogoSpin($('m-brand'), () => { gameSounds.hitSound(0, false); logoClicks.hit(); }, () => { audioCtx(); });
  if (typeof MutationObserver !== 'undefined') new MutationObserver(() => { if (el.hidden) logoClicks.reset(); }).observe(el, { attributes: true, attributeFilter: ['hidden'] });
  const nudge = $('m-account-nudge'), pill = $('m-profile1');
  let nudgeTimer: ReturnType<typeof setTimeout> | undefined;
  function dismissNudge(): void {
    if (nudge.hidden) return;
    const hadFocus = document.activeElement === nudge;   // hiding the focused bubble would drop the focus first
    nudge.hidden = true;
    clearTimeout(nudgeTimer); nudgeTimer = undefined;
    document.removeEventListener('pointerdown', onPointer, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKey, true);
    if (hadFocus) pill.focus();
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
  const taglines = MAIN_TAGLINES;
  $('m-main-tagline').dataset.i18n = taglines[Math.floor(Math.random() * taglines.length)];
  $('m-playbig').addEventListener('click', () => { ctx.screens.modeSelect.render(); ctx.router.show('m-sub'); });
  el.querySelectorAll<HTMLElement>('.sub [data-quick]').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.quick === '2p') { const { locked, reason } = twoPlayerLock(ctx.deviceEnv()); if (locked) { toast(reason!); return; } }
    const card = document.querySelector<HTMLElement>(`.modebtn[data-mode="${b.dataset.quick}"]`); if (card) card.click();
  }));
  $('m-shop1').addEventListener('click', () => ctx.actions.openShop());
  $('m-replays1').addEventListener('click', () => ctx.actions.openReplays());
  $('m-ach1').addEventListener('click', () => ctx.actions.showStats('menu', 'ach'));
  $('m-profile1').addEventListener('click', () => ctx.actions.showProfile('step1'));
  $('m-admin1').addEventListener('click', () => { if (ctx.admin?.view.allowed) ctx.admin?.open(); });
  $('m-credits1').addEventListener('click', () => ctx.actions.openCredits());
  $('m-news-icon').addEventListener('click', () => ctx.actions.openNews());
  $('m-news-list').addEventListener('click', e => {
    const item = closestTarget(e, '[data-news-id]');
    if (item) ctx.actions.openNews(item.dataset.newsId);
  });
  let newsKey = '';
  /** Panel entries (rebuilt only when language or the newest ids change, so focus survives other re-renders) and the unread badge. */
  function renderNews(): void {
    const lang = getLang(), latest = newestFirst(NEWS).slice(0, PANEL_ENTRIES);
    const key = `${lang}|${latest.map(e => e.id).join()}`;
    if (key !== newsKey) {
      newsKey = key;
      $('m-news-list').innerHTML = latest.map(e => `<li><button class="news-item" data-news-id="${esc(e.id)}"><time datetime="${e.date}">${esc(newsDate(e.date, lang))}</time><b>${esc(e[lang].headline)}</b><span>${esc(e[lang].extract)}</span></button></li>`).join('');
    }
    const account = ctx.account;
    const pending = account?.view.enabled && !account.ready && !account.view.session;
    const unread = pending ? 0 : unreadCount(NEWS, ctx.session.newsRead, Date.now(), account?.view.session?.previousVisit);
    const badge = $('m-news-badge'), icon = $('m-news-icon');
    badge.hidden = unread === 0; badge.textContent = unread > 99 ? '99+' : String(unread);
    const label = unread ? t('menu.news.iconUnread', { n: unread }) : t('menu.news.icon');
    icon.setAttribute('aria-label', label);
    const headBadge = $('m-news-heading-badge'), heading = $('m-news-heading');
    headBadge.hidden = unread === 0; headBadge.textContent = badge.textContent;
    if (unread) heading.setAttribute('aria-label', label); else heading.removeAttribute('aria-label');
  }
  /** Ohne aktives Profil ist die Kachel gesperrt (Klick zeigt nur den Hinweis). */
  function render(): void {
    renderNews();
    $('m-admin1').hidden = !ctx.admin?.view.allowed;
    const { locked, title } = inventoryTile(ctx.session.profile);
    for (const b of [$('m-inv1'), $('m-wardrobe')]) {
      b.classList.toggle('locked', locked); b.setAttribute('aria-disabled', String(locked));
      if (b.id === 'm-wardrobe') b.title = title;
      describeLock(b, $(`${b.id}-reason`), locked ? title : null);
    }
    const q = el.querySelector<HTMLElement>('.sub [data-quick="2p"]')!, lock = twoPlayerLock(ctx.deviceEnv());
    q.hidden = lock.locked;   // gesperrt: Schnellknopf entfällt; die Play-Karte zeigt die Sperre (#547)
    const f = ctx.query.features;   // Puristen-Modus: Dock ohne Inventar, Replays und Erfolge
    const enabled = !!ctx.account?.view.enabled, signedIn = !!ctx.account?.view.session;
    pill.classList.toggle('account-signed-in', enabled && signedIn);
    pill.classList.toggle('account-signed-out', enabled && !signedIn && f.accountNudges);
    // The painter (updateProfileButton) owns data-label; the state suffix is appended here and kept for its repaints.
    const suffix = enabled ? ` · ${t(signedIn ? 'account.pill.signedIn' : 'account.pill.signedOut')}` : '';
    pill.dataset.accountState = suffix;
    if (pill.dataset.label) pill.setAttribute('aria-label', pill.dataset.label + suffix);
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
    // The shop needs a profile to buy for (#1061); Purist hides it like the other docks.
    $('m-shop1').hidden = !ctx.session.profile || !f.shop;
    for (const [id, on] of [['m-inv1', f.inventory], ['m-wardrobe', f.inventory], ['m-replays1', f.replays], ['m-ach1', f.achievements]] as const) $(id).style.display = on ? '' : 'none';
    renderQuests();
    tooltips.forEach(tip => tip.refresh());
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
