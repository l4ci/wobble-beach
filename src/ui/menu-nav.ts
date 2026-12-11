import { $ } from './dom';
import { screenMeta, type ScreenId } from '../config/screens';
import type { ScreenRouter } from './router';
import type { ScreenHandle } from './screens/types';

/** What Esc does in a view: click the view's Back button (in the pause, the X that resumes) or nothing. */
export type BackStep = { click: string } | null;

/** Pure mapping view → Esc step. `tourDone`: the tournament is over (while it runs, Esc does not abort). */
export function backStep(id: ScreenId | null, tourDone: boolean): BackStep {
  if (!id) return null;
  if (id === 'tour') return tourDone ? { click: 't-abort' } : null;
  const click = screenMeta(id).backButton;
  return click ? { click } : null;   // main menu: nothing; onboarding names its Back per view (ScreenDef.back, #2306)
}

/** Esc = one level back: runs the step of the visible view. */
export function menuBack(d: { router: ScreenRouter; tourDone(): boolean }): void {
  // An open modal dialog (the weekly event popup) takes Back first: it closes, the screen stays.
  const id = d.router.visible(), dialog = id ? document.getElementById(id)?.querySelector('[role="dialog"][aria-modal="true"]:not([hidden])') : null;
  if (dialog) { dialog.dispatchEvent(new Event('dialog-close')); return; }
  // A screen whose Back depends on its inner view names that button itself, or none (#2306).
  const own = id ? d.router.backOf(id) : null;
  if (own) { const root = document.getElementById(id!); if (root) own(root)?.click(); return; }
  const step = backStep(id, d.tourDone());
  if (step) $(step.click).click();
}

export type ChipOwner = 'tour' | 'onboarding' | 'profile' | 'tournamentSetup' | 'settings' | 'onlineLobby' | 'matchSetup';

/** Which view owns a chip container (and must be redrawn after the click). */
export function chipOwner(el: { closest(sel: string): unknown }): ChipOwner {
  if (el.closest('#tour')) return 'tour';
  if (el.closest('#m-onboard')) return 'onboarding';
  if (el.closest('#m-profile')) return 'profile';
  if (el.closest('#m-tour')) return 'tournamentSetup';
  if (el.closest('#m-settings')) return 'settings';
  if (el.closest('#m-online')) return 'onlineLobby';
  return 'matchSetup';
}

export interface ChipScreens {
  onboarding: ScreenHandle; profile: ScreenHandle; tournamentSetup: ScreenHandle; settings: ScreenHandle; onlineLobby: ScreenHandle; matchSetup: ScreenHandle;
}

/** After a chip click (after onPick): redraw the owning view. The tournament overlay redraws itself. */
export function redrawAfterChipPick(screens: ChipScreens, el: { closest(sel: string): unknown }): void {
  const owner = chipOwner(el);
  if (owner !== 'tour') screens[owner].render();
}

/**
 * What a tap on the overlay does: the same as the view's X. No step for onboarding, main menu and a running tournament (no X),
 * the wardrobe (own outside-tap logic with a release check) and the pause (its backdrop catches every tap).
 */
export function outsideTapStep(id: ScreenId | null, tourDone: boolean): { click: string } | null {
  if (id === 'm-inventory' || id === 'm-pause') return null;
  const step = backStep(id, tourDone);
  return step;
}

export interface OutsideTap {
  /** Remembers the pointer press. */
  down(target: unknown): void;
  /** True only if press and click were both on the overlay; the press counts only once. */
  click(target: unknown): boolean;
  cancel(): void;
}

/** A drag that starts in the panel and ends outside produces a click on the overlay; only the press reveals the origin. */
export function createOutsideTap(isOverlay: (target: unknown) => boolean): OutsideTap {
  let pressed = false;
  return {
    down(target) { pressed = isOverlay(target); },
    click(target) { const hit = pressed && isOverlay(target); pressed = false; return hit; },
    cancel() { pressed = false; },
  };
}

/**
 * A tap or click on the overlay outside the panel runs the X's step (same click, same history step).
 * Only while a card is open: replay playback and pause leave the menu visible but without a card (`.cv`); the tournament overlay takes precedence.
 */
export function bindOutsideTap(menu: HTMLElement, d: { router: Pick<ScreenRouter, 'visible'>; tourDone(): boolean; tourOpen(): boolean }): void {
  const gesture = createOutsideTap(target => target === menu);
  menu.addEventListener('pointerdown', e => gesture.down(e.target));
  menu.addEventListener('pointercancel', () => gesture.cancel());
  menu.addEventListener('click', e => {
    if (!gesture.click(e.target) || d.tourOpen() || !menu.querySelector('.cv:not([hidden])')) return;
    const step = outsideTapStep(d.router.visible(), d.tourDone());
    if (step) $(step.click).click();
  });
}
