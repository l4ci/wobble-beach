import { preferredInputs } from '../profile/input-selection';
import { effectivePairing, resolveActiveRef } from '../profile/player-slots';
import type { SessionView } from './context';
import type { TouchJump } from '../config/types';
import { DEFAULT_BINDINGS, type Bindings, type KeyBindings } from '../config/bindings';
import { keyLabel } from '../config/binding-labels';
import { t } from '../i18n';

export interface ModeDefaultsEnv {
  session: SessionView;
  hasFine: boolean;
  hasCoarse?: boolean;
  hasTilt?: boolean;
  gamepads?: number;
  twoHumans(): boolean;
  applyProfileToPlayer1(): void;
  applyCoopProfiles(): void;
  applyColors(reroll: boolean): void;
  refreshHelp(): void;
}

/** Nach einem Moduswechsel: Profile den Spielern zuordnen, Geräte konkretisieren und trennen, Hinweis erneuern. */
export function applyModeDefaults(e: ModeDefaultsEnv): void {
  const S = e.session, devs = S.devs;
  const two = e.twoHumans();
  S.coopProf[0] = resolveActiveRef(S.coopProf[0], S.profile ? S.profile.id : null);
  if (S.profile && S.mode === 'bot') e.applyProfileToPlayer1();
  if (two) e.applyCoopProfiles();
  const caps = { hasFine: e.hasFine, hasCoarse: e.hasCoarse ?? !e.hasFine, hasTilt: e.hasTilt ?? false };
  if (two && S.mode !== 'tournament') {
    for (const i of [0, 1] as const) if (devs[i] === 'auto') devs[i] = preferredInputs(S.inputPreferences, resolveActiveRef(S.coopProf[i], S.profile?.id ?? null), caps)[0];
    [devs[0], devs[1]] = effectivePairing(devs[0], devs[1], false, { ...caps, gamepads: e.gamepads ?? 0, localCoop: true });
  } else if (!two) devs[0] = preferredInputs(S.inputPreferences, S.profile?.id ?? null, caps)[0];
  // Picks changed under another mode (bots keeps its own roll) resolve for the new one. Tournament, bots and online keep their backdrop colours.
  if (S.mode === 'bot' || S.mode === '2p') e.applyColors(false);
  e.refreshHelp();
}

export interface HelpEnv { mode: string; two: boolean; touchJump: TouchJump | string; touchFixed?: boolean; device0: string; tiltDenied: boolean; bindings: Readonly<Bindings> }

const sameKeys = (a: Readonly<KeyBindings>, b: Readonly<KeyBindings>): boolean => (Object.keys(b) as (keyof KeyBindings)[]).every(k => a[k] === b[k]);
/** Move and jump keys of one keyboard set for the help line (#838): "A D" and "W Space". */
const moveKeys = (k: Readonly<KeyBindings>): string => `${keyLabel(k.left!)} ${keyLabel(k.right!)}`;
const jumpKeys = (k: Readonly<KeyBindings>): string => [k.jump, k.jump2].filter((c): c is string => c !== null).map(keyLabel).join(' ');

/** The keyboard help line; with rebound keys (#838) the two- and one-player lines name the effective keys. */
function keyboardHelp(e: HelpEnv): string {
  if (e.mode === 'tournament') return t('menu.help.kb.tour');
  if (e.mode === 'bots') return t('menu.help.kb.bots');
  const { wasd, arrows } = e.bindings;
  if (sameKeys(wasd, DEFAULT_BINDINGS.wasd) && sameKeys(arrows, DEFAULT_BINDINGS.arrows)) return t(e.two ? 'menu.help.kb.two' : 'menu.help.kb.solo');
  const keys = { wasdMove: moveKeys(wasd), wasdJump: jumpKeys(wasd), arrowsMove: moveKeys(arrows), arrowsJump: jumpKeys(arrows) };
  return t(e.two ? 'menu.help.kb.two.custom' : 'menu.help.kb.solo.custom', keys);
}

/** Steuerungshinweise nach Modus und tatsächlich gewähltem Gerät (nach verweigerter Neigung steht dort wieder Touch). */
export function controlHelpText(e: HelpEnv): { kb: string; touch: string } {
  const bots2 = e.mode === 'bots';
  const kb = keyboardHelp(e);
  const touch = t(bots2 ? 'menu.help.touch.bots'
    : e.two ? (e.touchJump === 'stick' ? 'menu.help.touch.twoStick' : 'menu.help.touch.two')
    : e.device0 === 'tilt' && !e.tiltDenied ? 'menu.help.touch.tilt'
    : e.touchJump === 'stick' ? 'menu.help.touch.soloStick'
    : 'menu.help.touch.solo');
  return { kb, touch };
}

/** Schreibt die Hinweise in den DOM. */
export function renderControlHelp(e: HelpEnv): void {
  const { kb, touch } = controlHelpText(e);
  document.getElementById('helpkb')!.textContent = kb;
  (document.querySelector('#help .touch') as HTMLElement).textContent = touch;
  document.getElementById('help')!.style.opacity = '';
}
