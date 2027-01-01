import { teamDevice, type TeamSeats } from '../config/team';
import { preferredInputs } from '../profile/input-selection';
import { effectivePairing, resolveActiveRef } from '../profile/player-slots';
import type { SessionView } from './context';
import type { Device, TouchJump } from '../config/types';
import { DEFAULT_BINDINGS, type Bindings, type KeyBindings } from '../config/bindings';
import { buttonLabel, keyLabel } from '../config/binding-labels';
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

/** After a mode change: assign profiles to players, make devices concrete and separate them, renew the hint. */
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

export interface HelpEnv {
  mode: string; two: boolean; touchJump: TouchJump | string; touchFixed?: boolean; touchAutoHide?: boolean;
  /** The device of each local human by side; `null` for a side nobody steers here (bot, remote player, tournament overview). */
  devices: readonly [Device | null, Device | null];
  tiltDenied: boolean; bindings: Readonly<Bindings>;
  /** The control at each place of a team match (#3000), in place of `devices`. */
  team?: TeamSeats;
}

const sameKeys = (a: Readonly<KeyBindings>, b: Readonly<KeyBindings>): boolean => (Object.keys(b) as (keyof KeyBindings)[]).every(k => a[k] === b[k]);
/** Move and jump keys of one keyboard set for the help line (#838): "A D" and "W Space". */
const moveKeys = (k: Readonly<KeyBindings>): string => `${keyLabel(k.left!)} ${keyLabel(k.right!)}`;
const jumpKeys = (k: Readonly<KeyBindings>): string => [k.jump, k.jump2].filter((c): c is string => c !== null).map(keyLabel).join(' ');
const padJump = (b: Readonly<Bindings>): string => [b.pad.jump, b.pad.jump2].filter((n): n is number => n !== null).map(buttonLabel).join(' ');
/** Standard-mapping Start: the pad button that pauses (`MENU_BUTTONS` in src/input/gamepad.ts). */
const PAD_PAUSE = 9;
const SEP = ' · ';

/** The keyboard line of a side set to `auto` (every device steers): the pre-#2645 text, with rebound keys (#838) named. */
function keyboardHelp(e: HelpEnv): string {
  if (e.mode === 'tournament') return t('menu.help.kb.tour');
  const { wasd, arrows } = e.bindings;
  if (sameKeys(wasd, DEFAULT_BINDINGS.wasd) && sameKeys(arrows, DEFAULT_BINDINGS.arrows)) return t(e.two ? 'menu.help.kb.two' : 'menu.help.kb.solo');
  const keys = { wasdMove: moveKeys(wasd), wasdJump: jumpKeys(wasd), arrowsMove: moveKeys(arrows), arrowsJump: jumpKeys(arrows) };
  return t(e.two ? 'menu.help.kb.two.custom' : 'menu.help.kb.solo.custom', keys);
}

/**
 * Move and jump of one device as a fragment of a line. Touch names the player's own court half, as two people share the
 * screen. `paired` fragments follow "P1: ", so they carry no label and no colon of their own.
 */
function devicePart(device: Device, b: Readonly<Bindings>, paired = false): string {
  if (device === 'wasd' || device === 'arrows') return t('menu.help.keys', { move: moveKeys(b[device]), jump: jumpKeys(b[device]) });
  if (device === 'gamepad') return t('menu.help.keys', { move: t('menu.ctrl.stickPad'), jump: padJump(b) });
  if (device === 'mouse') return t(paired ? 'menu.help.mousePart' : 'menu.help.mouse');
  return t('menu.help.touchPart');
}
/** The pause control the players in `devices` have at hand: Esc with a keyboard or mouse, Start on a pad, none on touch (the menu button). */
function pausePart(devices: readonly Device[]): string[] {
  if (devices.some(d => d === 'wasd' || d === 'arrows' || d === 'mouse')) return [t('menu.help.pause', { key: 'Esc' })];
  return devices.includes('gamepad') ? [t('menu.help.pause', { key: buttonLabel(PAD_PAUSE) })] : [];
}
/** One touch player alone: with fixed controls and auto-hide off only the controls take taps (#3247), else the wide areas do. */
function touchSoloLine(e: HelpEnv): string {
  const cross = e.touchJump === 'stick';
  if (e.touchFixed && !e.touchAutoHide) return t(cross ? 'menu.help.touch.crossFixed' : 'menu.help.touch.soloFixed');
  return t(cross ? 'menu.help.touch.soloStick' : 'menu.help.touch.solo');
}
/** One player alone on this device: the whole screen is theirs, so touch and tilt keep their own full lines. */
function soloLine(e: HelpEnv, device: Device): string {
  if (device === 'tilt') return t('menu.help.touch.tilt');
  if (device === 'touch') return touchSoloLine(e);
  return [devicePart(device, e.bindings), ...pausePart([device])].join(SEP);
}
/** Two people at one device: each side names its own controls; two touch players keep the line about the two halves. */
function localLine(e: HelpEnv, humans: readonly Device[]): string {
  if (humans.every(d => d === 'touch')) return t(e.touchJump === 'stick' ? 'menu.help.touch.twoStick' : 'menu.help.touch.two');
  const parts = humans.map(d => devicePart(d, e.bindings, humans.length === 2));
  const line = parts.length === 2 ? t('menu.help.two', { p1: parts[0], p2: parts[1] }) : parts[0];
  return [line, ...pausePart(humans)].join(SEP);
}

/**
 * Controls hints by mode and by the device each local player steers with (#2645): a line names only controls that
 * work (after denied tilt it shows touch). Both surfaces get that line; they differ only where no concrete device
 * is known (bot vs bot, the tournament overview, a side on `auto`) and the pointer type of the screen picks one.
 */
export function controlHelpText(e: HelpEnv): { kb: string; touch: string } {
  if (e.mode === 'bots') return { kb: t('menu.help.kb.bots'), touch: t('menu.help.touch.bots') };
  const people = e.team?.flatMap(c => c ? [teamDevice(c)] : []);
  // Several people have a legend each on their side of the court; the line keeps the key they share.
  if (people && people.length > 1) { const line = pausePart(people).join(SEP); return { kb: line, touch: line }; }
  const humans = (people as readonly (Device | null)[] | undefined ?? e.devices).filter((d): d is Device => d !== null).map(d => d === 'tilt' && e.tiltDenied ? 'touch' : d);
  if (!humans.length || humans.includes('auto')) {
    return { kb: keyboardHelp(e), touch: e.two ? t(e.touchJump === 'stick' ? 'menu.help.touch.twoStick' : 'menu.help.touch.two') : touchSoloLine(e) };
  }
  const line = e.two ? localLine(e, humans) : soloLine(e, humans[0]);
  return { kb: line, touch: line };
}

/** Writes the hints into the DOM. */
export function renderControlHelp(e: HelpEnv): void {
  const { kb, touch } = controlHelpText(e);
  document.getElementById('helpkb')!.textContent = kb;
  (document.querySelector('#help .touch') as HTMLElement).textContent = touch;
  document.getElementById('help')!.style.opacity = '';
}
