import { resolveActiveRef, resolveAutoDevice, separateDevices } from '../profile/player-slots';
import { $, replay } from '../ui/dom';
import { menuEl, menuBtn, hasFine } from '../ui/context';
import type { ScreenRouter } from '../ui/router';
import { createMenuKeyboard, type MenuKeyboard } from '../ui/keyboard-nav';
import { configureChips } from '../ui/components/chips';
import type { ScreenHandle } from '../ui/screens/types';
import { app, S, devs, tour, match, twoHumans } from './host';
import { saveSettings } from './persistence';
import { applyCoopProfiles, applyProfileToPlayer1 } from './profile-service';

/** Was das Menü von der Verdrahtung braucht. Die Screens hängen erst nach dem Aufbau ein, daher Thunks. */
export interface MenuDeps {
  router: ScreenRouter;
  screens: () => {
    onboarding: ScreenHandle; mainMenu: ScreenHandle; pauseMenu: ScreenHandle; profile: ScreenHandle;
    tournamentSetup: ScreenHandle; settings: ScreenHandle; matchSetup: ScreenHandle; onlineLobby: ScreenHandle;
  };
  resumeGame(): void;
  pauseGame(): void;
  releasePointerLock(): void;
  resetInput(): void;
  /** Neigung verweigert: 'tilt' gilt als Touch, der Hinweis darf sie nicht anpreisen */
  tiltDenied(): boolean;
}

export interface Menu extends MenuKeyboard {
  menuOpen(): boolean;
  menuBack(): void;
  openMenu(kind: 'start' | 'pause'): void;
  closeMenu(): void;
  applyModeDefaults(): void;
  refreshHelp(): void;
}

/** Menü (Start & Pause): Öffnen/Schließen, Esc-Ebene zurück, Tastaturführung, Moduswechsel-Defaults, Chip-Nachlauf. */
export function createMenu(d: MenuDeps): Menu {
  const { router } = d;
  const { menuKey, kbRefocus } = createMenuKeyboard(menuEl, router);
  menuEl.addEventListener('pointerdown', () => menuEl.classList.remove('kb'));   // Maus/Touch: Fokusring wieder aus
  function menuOpen(): boolean { return !menuEl.classList.contains('hidden') || !$('tour').classList.contains('hidden'); }
  // Esc = eine Ebene zurück, Pfeile = räumlich zum nächsten Element, Enter/Leertaste = aktivieren (nativ bei Buttons)
  function menuBack(): void {
    const id = router.visible(); if (!id) return;
    const click = (id: string) => $(id).click();
    switch (id) {
      case 'm-step2': click('m-back'); break;
      case 'm-sub': click('m-sub-back'); break;
      case 'm-online': click('ol-back'); break;
      case 'm-online-status': click('os-back'); break;
      case 'm-settings': click('m-settings-back'); break;
      case 'm-profile': click('pf-back'); break;
      case 'm-credits': click('m-credits-back'); break;
      case 'm-inventory': click('inv-back'); break;
      case 'm-shop': click('shop-back'); break;
      case 'm-tour': click('t-back'); break;
      case 'm-pause': d.resumeGame(); break;
      case 'tour': if (tour.stage === 'done') $('t-abort').click(); break;   // laufendes Turnier: Esc bricht nicht ab
      default: break;   // Hauptmenü / Onboarding: nichts
    }
  }
  // Nach jedem Chip-Klick (nach onPick): speichern und die passende Ansicht neu zeichnen
  configureChips({ afterPick(el) {
    saveSettings();
    if (el.closest('#tour')) return;
    const s = d.screens();
    if (el.closest('#m-onboard')) s.onboarding.render();
    else if (el.closest('#m-profile')) s.profile.render();
    else if (el.closest('#m-tour')) s.tournamentSetup.render();
    else if (el.closest('#m-settings')) s.settings.render();
    else if (el.closest('#m-online')) s.onlineLobby.render();
    else s.matchSetup.render();
  } });
  function openMenu(kind: 'start' | 'pause'): void {
    const s = d.screens();
    app.ui.menuMode = kind; menuEl.classList.remove('hidden'); menuBtn.classList.add('hidden'); $('help').style.display = 'none';
    router.show(kind === 'pause' ? 'm-pause' : !S.profile ? 'm-onboard' : 'm-step1');
    if (kind !== 'pause' && !S.profile) s.onboarding.render();
    if (kind !== 'pause') { s.mainMenu.render(); $('m-title').textContent = 'Wobble Beach'; replay($('m-step1')); } else { s.pauseMenu.render(); replay($('m-pause')); }
    d.releasePointerLock();
    d.resetInput();
  }
  function closeMenu(): void { menuEl.classList.add('hidden'); menuBtn.classList.remove('hidden'); $('help').style.display = ''; }
  function applyModeDefaults(): void {
    const two = twoHumans();
    S.coopProf[0] = resolveActiveRef(S.coopProf[0], S.profile ? S.profile.id : null);
    if (S.profile && S.mode === 'bot') applyProfileToPlayer1();
    if (two) applyCoopProfiles();
    if (two) { devs[0] = resolveAutoDevice(devs[0], 0, hasFine); separateDevices(devs, 0); }
    else if (!hasFine && devs[0] !== 'touch' && devs[0] !== 'tilt') devs[0] = 'auto';
    refreshHelp();
  }
  /** Steuerungshinweise nach Modus und tatsächlich gewähltem Gerät (nach verweigerter Neigung steht dort wieder Touch). */
  function refreshHelp(): void {
    const two = twoHumans(), bots2 = S.mode === 'bots';
    $('helpkb').textContent = S.mode === 'tournament' ? 'Turnier: Geräte stehen im Spielplan · Esc = Pause' : bots2 ? 'Bot gegen Bot – lehn dich zurück. Esc oder Menü pausiert.'
      : two ? 'P1: A/D bewegen, W/Leertaste springen · P2: ← → bewegen, ↑ springen · Esc = Pause'
      : 'Tastatur: ← → / A D bewegen, ↑ W Leertaste springen · Maus: Klick fängt die Maus ein, bewegen = laufen, Klick = springen · Esc = Pause';
    (document.querySelector('#help .touch') as HTMLElement).textContent = bots2 ? 'Bot gegen Bot – Menü-Button pausiert.'
      : two ? (S.touchJump === 'stick' ? 'Linke Hälfte = P1, rechte Hälfte = P2: Finger ziehen = laufen, nach oben ziehen oder kurz tippen = springen' : 'Linke Hälfte = P1, rechte Hälfte = P2: Finger ziehen = laufen · zweiter Finger oder kurz tippen = springen')
      : devs[0] === 'tilt' && !d.tiltDenied() ? 'Gerät kippen = laufen · Tippen = Springen · ⟲ oben = neu ausrichten'
      : S.touchJump === 'stick' ? 'Linke Hälfte: Finger auflegen & ziehen = Stick, nach oben = Springen · Rechte Hälfte: Tippen = Springen'
      : 'Linke Hälfte: Finger auflegen & ziehen = Stick · Rechte Hälfte: Tippen = Springen';
    $('help').style.opacity = '';
  }
  menuBtn.addEventListener('click', () => { if (match.phase === 'menu') openMenu('start'); else d.pauseGame(); });
  return { menuKey, kbRefocus, menuOpen, menuBack, openMenu, closeMenu, applyModeDefaults, refreshHelp };
}
