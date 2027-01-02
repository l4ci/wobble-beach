import type { ScreenRouter } from './router';
import { $opt } from './dom';
import { isScreenId, screenMeta } from '../config/screens';
import type { MenuAction } from '../input/types';
import { dismissStack } from './dismiss-stack';
import { dropdownAction } from './components/dropdown';

export interface MenuKeyboard {
  menuKey(e: KeyboardEvent): void;
  menuAction(action: MenuAction): void;
  kbRefocus(preserveScreen?: string, onlyWhileShowing?: boolean): void;
  /** Last input kind. Pointer input (mouse, touch) never gets automatic focus; everything else does. */
  noteInput(kind: 'pointer' | 'other'): void;
}

// Esc = one level back, arrows = spatially to the next element, Enter/Space = activate (native on buttons)
export function createMenuKeyboard(menuEl: HTMLElement, router: ScreenRouter, back: () => void = () => {}): MenuKeyboard {
  // Starts true: before any interaction a screen change (page load, URL) must not move focus or show a ring.
  let pointerInput = true;
  function visibleView(): HTMLElement | null {
    const id = router.visible();
    return id ? $opt(id) : null;
  }
  function menuFocusables(v: HTMLElement): HTMLElement[] {
    // An open modal dialog owns the focus: only its controls count, and nothing inert does (focus() on it does nothing).
    const dialog = menuEl.querySelector?.(':scope > [role="dialog"][aria-modal="true"]:not([hidden])')
      ?? v.querySelector('[role="dialog"][aria-modal="true"]:not([hidden])');
    // The shared toolbar and the search indicator (#1719) sit over every screen: arrows and the pad reach them too.
    const shared = dialog ? [] : [$opt('app-controls'), $opt('online-quick-bar')].flatMap(host => [...host?.querySelectorAll('button') ?? []]);
    // The screen this one stands on (#3084): its bar stays in reach, the rest of it is inert.
    const below = dialog || !isScreenId(v.id) ? undefined : screenMeta(v.id).over;
    if (below) shared.push(...$opt(below)?.querySelectorAll('button') ?? []);
    return ([...(dialog ?? v).querySelectorAll('button, input, select, textarea, a[href], [tabindex="0"]'), ...shared] as HTMLElement[]).filter(el => {
      if ((el as HTMLButtonElement).disabled || el.closest('[hidden], [inert]')) return false;
      const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
    });
  }
  function primaryOf(v: HTMLElement): HTMLElement | null {
    const p = isScreenId(v.id) ? router.primaryOf(v.id) : null;
    if (!p) return null;
    return typeof p === 'function' ? p(v) : $opt(p);
  }
  // After a view change without pointer (keyboard, screen reader, switch): focus on the main element of the new view
  function kbRefocus(preserveScreen?: string, onlyWhileShowing = false): void {
    if (pointerInput) return;
    const scheduledOn = document.activeElement;
    setTimeout(() => {
      // The menu may have closed, or a pointer may have taken over, during the delay: never steal focus from the game then.
      if (pointerInput || menuEl.classList.contains('hidden')) return;
      const v = visibleView(); if (!v) return;
      // A refocus for one screen's show (`onlyWhileShowing`) is stale once that screen is gone: a stalled page can run an Escape
      // before the timer, and the late timer would spend the return target the Back already used (#2703).
      if (onlyWhileShowing && preserveScreen && isScreenId(preserveScreen) && !router.isVisible(preserveScreen)) return;
      const items = menuFocusables(v);
      // Settings Back may already have restored the shared gear; keep that focus.
      if ($opt('app-controls')?.contains(document.activeElement) && items.includes(document.activeElement as HTMLElement)) return;
      // A closed dialog gave the focus back to its opener: keep it there.
      if ((document.activeElement as HTMLElement | null)?.getAttribute('aria-haspopup') === 'dialog' && items.includes(document.activeElement as HTMLElement)) return;
      // Native Enter may rerender a control and restore its focus without navigating.
      if (v.id === preserveScreen && items.includes(document.activeElement as HTMLElement)) return;
      // The new screen already placed the focus after this refocus was scheduled (the play screen's return target, #1818):
      // keep it. A Back by Escape schedules one refocus and the screen change another, and a one-shot primary is spent by the second.
      if (document.activeElement !== scheduledOn && items.includes(document.activeElement as HTMLElement)) return;
      const p = primaryOf(v), target = p && items.includes(p) ? p : items[0];
      if (target) { target.focus(); menuEl.classList.add('kb'); }
    }, 30);
  }
  function menuKey(e: KeyboardEvent): void {
    const v = visibleView(); if (!v) return;
    pointerInput = false;
    const dirs: Record<string, MenuAction> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
    const items = menuFocusables(v);
    const cur = items.includes(document.activeElement as HTMLElement) ? document.activeElement as HTMLElement : null;
    if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      if (e.isComposing) return;   // This Enter commits an IME composition (#1784 F8).
      // One press, one click, here for the browser's own: it clicks on every repeat, also the control that took the focus after the first.
      if (e.repeat && (cur?.tagName === 'BUTTON' || cur?.tagName === 'A')) { e.preventDefault(); return; }
      if (cur && cur.tagName !== 'INPUT' && cur.tagName !== 'SELECT') {
        if (cur.tagName !== 'A') kbRefocus(v.id);   // buttons: native; links follow natively, without refocus
        return;
      }
      if (e.repeat) return;   // one press, one click: a held Enter must not also press the button that takes its place (#3092)
      // Like the pad's confirm: only a primary the focus could reach. An open modal dialog keeps the screen's primary out of
      // that list, so Enter with the focus on the page body never starts what sits behind it (`inert` does not stop click()).
      const p = primaryOf(v); if (p && items.includes(p)) { e.preventDefault(); p.click(); kbRefocus(); }
      return;
    }
    if (e.code === 'Space') { if (cur) return; e.preventDefault(); return; }   // Space without focus: nothing (no game start)
    const action = dirs[e.code]; if (!action) return;
    e.preventDefault();
    menuAction(action);
  }
  function moveFocus(v: HTMLElement, d: [number, number]): void {
    const items = menuFocusables(v);
    const cur = items.includes(document.activeElement as HTMLElement) ? document.activeElement as HTMLElement : null;
    if (!items.length) return;
    if (!cur) { const p0 = primaryOf(v); (p0 && items.includes(p0) ? p0 : items[0]).focus(); menuEl.classList.add('kb'); return; }
    const cr = cur.getBoundingClientRect(), cx = cr.left + cr.width / 2, cy = cr.top + cr.height / 2;
    let best: HTMLElement | null = null, bestScore = Infinity;
    // Left and right stay in a row of such a list (#2987): with buttons of different widths the next row's centre can be nearer.
    const row = d[0] ? cur.closest('[data-pad-rows] > *') : null;
    // Up and down go from one card row to the next (#3074): a control at the far end of the next row is nearer than anything in the
    // row after it. Along the row, the control closest to this one wins.
    for (const el of items) {
      if (el === cur || (row && !row.contains(el))) continue;
      const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      const dx = x - cx, dy = y - cy;
      const along = dx * d[0] + dy * d[1], across = Math.abs(dx * d[1]) + Math.abs(dy * d[0]);
      if (along < 4) continue;                                   // not in this direction
      // Up and down stay with the items beside a column of tabs (#2934); only left and right cross between the two.
      const beside: Element | null = d[1] ? el.closest('[aria-orientation="vertical"]') : null;
      if (beside && !beside.contains(cur) && cr.bottom > beside.getBoundingClientRect().top) continue;
      // Prefer overlap on the cross axis (same row/column), else distance
      const overlap = d[0] ? Math.min(cr.bottom, r.bottom) - Math.max(cr.top, r.top) : Math.min(cr.right, r.right) - Math.max(cr.left, r.left);
      const score = along + across * (d[1] && el.closest('.card-row') ? 0.05 : overlap > 0 ? 0.3 : 2.5);
      if (score < bestScore) { bestScore = score; best = el; }
    }
    // What hangs above a row as `data-pad-above` is one press up from each of its buttons (#3308: the weekend medal).
    const above = d[1] < 0 ? cur.parentElement?.querySelector<HTMLElement>(':scope > [data-pad-above]') : null;
    if (above && above !== cur && items.includes(above) && above.getBoundingClientRect().bottom <= cr.top) best = above;
    // A column of tabs (the wardrobe's categories, #2934) is entered at its chosen tab. Below its last tab are only tiles outside the visible list.
    const column = best?.closest('[aria-orientation="vertical"]'), from = cur.closest('[aria-orientation="vertical"]');
    if (column !== from) { if (from && d[1] > 0) return; best = column?.querySelector<HTMLElement>('[aria-selected="true"]') ?? best; }
    // Down enters such a group at its first control (#3067): below a field as wide as the card, the nearest centre says nothing.
    const group = d[1] > 0 ? best?.closest('[data-pad-first]') : null;
    if (group && !group.contains(cur)) best = items.find(el => group.contains(el)) ?? best;
    if (best) { best.focus(); best.scrollIntoView({ block: 'nearest', inline: 'nearest' }); menuEl.classList.add('kb'); }
  }
  function menuAction(action: MenuAction): void {
    const v = visibleView(); if (!v) return;
    if (dropdownAction(action)) return;   // an open dropdown list takes the action first
    pointerInput = false;
    menuEl.classList.add('kb');
    if (action === 'back' || action === 'pause') {
      if (dismissStack.back()) return;   // an open tip, popup or dialog takes Back (and Start) first (#2221)
      if (action === 'back' || v.id === 'm-pause') { back(); kbRefocus(v.id); }   // a Back that stays on the screen placed the focus itself (#2734)
      return;
    }
    if (action === 'confirm') {
      const items = menuFocusables(v);
      const target = items.includes(document.activeElement as HTMLElement) ? document.activeElement as HTMLElement : primaryOf(v);
      if (target && items.includes(target)) { target.click(); kbRefocus(v.id); }
      return;
    }
    const active = document.activeElement as HTMLInputElement | null;
    // Custom-rule tabs keep horizontal pad moves within their group; nearby rule chips can otherwise win the spatial score.
    if ((action === 'left' || action === 'right') && active?.getAttribute('role') === 'tab' && active.closest('[data-pad-tabs]')) {
      const tabs = [...active.closest('[data-pad-tabs]')!.querySelectorAll<HTMLElement>('[role=tab]')];
      const index = tabs.indexOf(active), step = action === 'left' ? -1 : 1;
      const target = tabs[(index + step + tabs.length) % tabs.length];
      target?.focus(); target?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      return;
    }
    if ((action === 'left' || action === 'right') && active?.tagName === 'INPUT' && active.type === 'range' && active.hasAttribute('data-pad-adjust') && v.contains(active)) {
      // A slider that opts in (the zoom bar, #1559) takes pad left/right like the arrow keys; other sliders keep spatial focus moves.
      if (action === 'left') active.stepDown(); else active.stepUp();
      active.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    const dirs: Partial<Record<MenuAction, [number, number]>> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
    const d = dirs[action]; if (d) moveFocus(v, d);
  }
  return { menuKey, menuAction, kbRefocus, noteInput(kind) { pointerInput = kind === 'pointer'; if (pointerInput) menuEl.classList.remove('kb'); } };
}
