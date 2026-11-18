import { $ } from './dom';
import { screenMeta, type ScreenId } from '../config/screens';
import type { ScreenRouter } from './router';
import type { ScreenHandle } from './screens/types';

/** Was Esc in einer Ansicht tut: einen Button der Ansicht klicken, das Spiel fortsetzen oder nichts. */
export type BackStep = { click: string } | 'resume' | null;

/** Reine Zuordnung Ansicht → Esc-Schritt. `tourDone`: das Turnier ist vorbei (läuft es noch, bricht Esc nicht ab). */
export function backStep(id: ScreenId | null, tourDone: boolean): BackStep {
  if (!id) return null;
  if (id === 'm-pause') return 'resume';
  if (id === 'tour') return tourDone ? { click: 't-abort' } : null;
  const click = screenMeta(id).backButton;
  return click ? { click } : null;   // Hauptmenü / Onboarding: nichts
}

/** Esc = eine Ebene zurück: führt den Schritt der sichtbaren Ansicht aus. */
export function menuBack(d: { router: ScreenRouter; tourDone(): boolean; resumeGame(): void }): void {
  // An open modal dialog (the weekly event popup) takes Back first: it closes, the screen stays.
  const id = d.router.visible(), dialog = id ? document.getElementById(id)?.querySelector('[role="dialog"][aria-modal="true"]:not([hidden])') : null;
  if (dialog) { dialog.dispatchEvent(new Event('dialog-close')); return; }
  const step = backStep(d.router.visible(), d.tourDone());
  if (step === 'resume') d.resumeGame();
  else if (step) $(step.click).click();
}

export type ChipOwner = 'tour' | 'onboarding' | 'profile' | 'tournamentSetup' | 'settings' | 'onlineLobby' | 'matchSetup';

/** Welche Ansicht einen Chip-Container besitzt (und nach dem Klick neu gezeichnet werden muss). */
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

/** Nach einem Chip-Klick (nach onPick): die besitzende Ansicht neu zeichnen. Das Turnier-Overlay zeichnet sich selbst. */
export function redrawAfterChipPick(screens: ChipScreens, el: { closest(sel: string): unknown }): void {
  const owner = chipOwner(el);
  if (owner !== 'tour') screens[owner].render();
}

/**
 * Was ein Tipp auf das Overlay tut: dasselbe wie das X der Ansicht. Kein Schritt für Onboarding, Hauptmenü und laufendes Turnier (kein X),
 * die Umkleide (eigene Außen-Tipp-Logik mit Loslass-Prüfung) und die Pause (ihr Hintergrund fängt jeden Tipp).
 */
export function outsideTapStep(id: ScreenId | null, tourDone: boolean): { click: string } | null {
  if (id === 'm-inventory' || id === 'm-pause') return null;
  const step = backStep(id, tourDone);
  return step === 'resume' ? null : step;
}

export interface OutsideTap {
  /** Zeigerdruck merken. */
  down(target: unknown): void;
  /** Wahr nur, wenn Druck und Klick beide auf dem Overlay lagen; der Druck gilt nur einmal. */
  click(target: unknown): boolean;
  cancel(): void;
}

/** Ein Zug, der im Panel beginnt und außerhalb endet, erzeugt einen Klick auf dem Overlay; nur der Druck verrät den Ursprung. */
export function createOutsideTap(isOverlay: (target: unknown) => boolean): OutsideTap {
  let pressed = false;
  return {
    down(target) { pressed = isOverlay(target); },
    click(target) { const hit = pressed && isOverlay(target); pressed = false; return hit; },
    cancel() { pressed = false; },
  };
}

/**
 * Tipp oder Klick auf das Overlay außerhalb des Panels führt den Schritt des X aus (gleicher Klick, gleicher History-Schritt).
 * Nur solange eine Karte offen ist: Replay-Wiedergabe und Pause lassen das Menü sichtbar, aber ohne Karte (`.cv`); das Turnier-Overlay hat Vorrang.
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
