import { resolveActiveRef, resolveAutoDevice, separateDevices } from '../profile/player-slots';
import type { SessionView } from './context';
import type { TouchJump } from '../config/types';

export interface ModeDefaultsEnv {
  session: SessionView;
  hasFine: boolean;
  twoHumans(): boolean;
  applyProfileToPlayer1(): void;
  applyCoopProfiles(): void;
  refreshHelp(): void;
}

/** Nach einem Moduswechsel: Profile den Spielern zuordnen, Geräte konkretisieren und trennen, Hinweis erneuern. */
export function applyModeDefaults(e: ModeDefaultsEnv): void {
  const S = e.session, devs = S.devs;
  const two = e.twoHumans();
  S.coopProf[0] = resolveActiveRef(S.coopProf[0], S.profile ? S.profile.id : null);
  if (S.profile && S.mode === 'bot') e.applyProfileToPlayer1();
  if (two) e.applyCoopProfiles();
  if (two) { devs[0] = resolveAutoDevice(devs[0], 0, e.hasFine); separateDevices(devs, 0); }
  else if (!e.hasFine && devs[0] !== 'touch' && devs[0] !== 'tilt') devs[0] = 'auto';
  e.refreshHelp();
}

export interface HelpEnv { mode: string; two: boolean; touchJump: TouchJump | string; device0: string; tiltDenied: boolean }

/** Steuerungshinweise nach Modus und tatsächlich gewähltem Gerät (nach verweigerter Neigung steht dort wieder Touch). */
export function controlHelpText(e: HelpEnv): { kb: string; touch: string } {
  const bots2 = e.mode === 'bots';
  const kb = e.mode === 'tournament' ? 'Turnier: Geräte stehen im Spielplan · Esc = Pause' : bots2 ? 'Bot gegen Bot – lehn dich zurück. Esc oder Menü pausiert.'
    : e.two ? 'P1: A/D bewegen, W/Leertaste springen · P2: ← → bewegen, ↑ springen · Esc = Pause'
    : 'Tastatur: ← → / A D bewegen, ↑ W Leertaste springen · Maus: Klick fängt die Maus ein, bewegen = laufen, Klick = springen · Esc = Pause';
  const touch = bots2 ? 'Bot gegen Bot – Menü-Button pausiert.'
    : e.two ? (e.touchJump === 'stick' ? 'Linke Hälfte = P1, rechte Hälfte = P2: Finger ziehen = laufen, nach oben ziehen oder kurz tippen = springen' : 'Linke Hälfte = P1, rechte Hälfte = P2: Finger ziehen = laufen · zweiter Finger oder kurz tippen = springen')
    : e.device0 === 'tilt' && !e.tiltDenied ? 'Gerät kippen = laufen · Tippen = Springen · ⟲ oben = neu ausrichten'
    : e.touchJump === 'stick' ? 'Linke Hälfte: Finger auflegen & ziehen = Stick, nach oben = Springen · Rechte Hälfte: Tippen = Springen'
    : 'Linke Hälfte: Finger auflegen & ziehen = Stick · Rechte Hälfte: Tippen = Springen';
  return { kb, touch };
}

/** Schreibt die Hinweise in den DOM. */
export function renderControlHelp(e: HelpEnv): void {
  const { kb, touch } = controlHelpText(e);
  document.getElementById('helpkb')!.textContent = kb;
  (document.querySelector('#help .touch') as HTMLElement).textContent = touch;
  document.getElementById('help')!.style.opacity = '';
}
