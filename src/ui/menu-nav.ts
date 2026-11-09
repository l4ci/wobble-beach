import { $ } from './dom';
import { screenMeta, isScreenId } from '../config/screens';
import type { ScreenRouter } from './router';
import type { ScreenHandle } from './screens/types';

/** Was Esc in einer Ansicht tut: einen Button der Ansicht klicken, das Spiel fortsetzen oder nichts. */
export type BackStep = { click: string } | 'resume' | null;

/** Reine Zuordnung Ansicht → Esc-Schritt. `tourDone`: das Turnier ist vorbei (läuft es noch, bricht Esc nicht ab). */
export function backStep(id: string | null, tourDone: boolean): BackStep {
  if (!id) return null;
  if (id === 'm-pause') return 'resume';
  if (id === 'tour') return tourDone ? { click: 't-abort' } : null;
  const click = isScreenId(id) ? screenMeta(id).backButton : undefined;
  return click ? { click } : null;   // Hauptmenü / Onboarding: nichts
}

/** Esc = eine Ebene zurück: führt den Schritt der sichtbaren Ansicht aus. */
export function menuBack(d: { router: ScreenRouter; tourDone(): boolean; resumeGame(): void }): void {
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
