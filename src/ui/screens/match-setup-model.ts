import type { GameMode } from '../../config/rules';
import type { Device, Profile } from '../../config/types';
import { levelFor } from '../../profile/economy';
import { visibleFeatures } from '../../profile/features';
import { showLocalIdentity, type LabelPolicy, type Participant } from '../../profile/participant-label';
import { inputConflict, type InputConflict, type InputEnvironment } from '../../profile/player-slots';
import type { TextKey } from '../../i18n';
import type { CurrentMatch } from '../../tournament/model';

/** What the setup screen shows for the current mode: which rows exist and which of them are replaced by the Custom rows. */
export interface SetupLayout {
  /** Local match (coop, bot or bot versus bot) outside a bracket: the Standard/Custom switch row is offered. A bracket match of a Custom run shows it locked. */
  rulesSwitch: boolean;
  /** Custom rows replace the sets and speed rows (in a bracket match of a Custom run: the run's rules, locked). */
  customRows: boolean;
  /** The bot difficulty row; two humans have no bot. */
  botLevel: boolean;
  /** Input rows: only in a bracket match (coop keeps them in the slots, versus a bot they live in the profile settings). */
  inputRows: boolean;
  /** The player name rows; versus a bot, device and player come from the profile and settings. */
  nameRows: boolean;
  /** Two player slots side by side instead of the rows (local coop outside a bracket). */
  coopSlots: boolean;
  /** The solo player row shows the profile chip instead of the name field. */
  profileChip: boolean;
  /** The solo player row shows the name field (no profile as solo player; neither coop nor bot versus bot). */
  nameField: boolean;
  /** Second input row (two humans). */
  secondInput: boolean;
  /** The colour section and its rows; coop keeps colours in the slots. */
  colorSection: boolean;
  colorRow1: boolean;
  colorRow2: boolean;
}

export interface SetupFacts {
  mode: GameMode;
  /** Two humans share this device (local coop or a bracket match between two humans). */
  twoHumans: boolean;
  /** A bracket match is the current one. */
  bracketMatch: boolean;
  /** The Custom rules are switched on. */
  customOn: boolean;
  /** A bracket match of a run that started with Custom rules (#1667): it plays by the run's copy, never the settings. */
  runCustom?: boolean;
  /** The signed-in profile; only versus a bot does it appear as the solo player. */
  profile: Profile | null;
}

export function setupLayout(f: SetupFacts): SetupLayout {
  const bots = f.mode === 'bots', vsBot = f.mode === 'bot';
  const two = f.twoHumans, bracket = f.bracketMatch;
  const customAllowed = (two || vsBot || bots) && !bracket, run = bracket && !!f.runCustom;
  const coopSlots = two && !bracket;
  const soloProfile = vsBot && f.profile !== null;
  return {
    rulesSwitch: customAllowed || run,
    customRows: (customAllowed && f.customOn) || run,
    botLevel: !two,
    inputRows: !vsBot && !bots && (!two || bracket),
    nameRows: !(vsBot || bots || bracket || two),
    coopSlots,
    profileChip: !coopSlots && !bots && soloProfile,
    nameField: !coopSlots && !bots && !soloProfile,
    secondInput: two,
    colorSection: !(bracket || vsBot || bots || two),
    colorRow1: !(bracket || soloProfile || bots),
    colorRow2: !(bracket || vsBot || bots),
  };
}

/** Where the names and profiles of the two sides come from; functions keep the lookups lazy, as the screen needs them. */
export interface SideSources {
  mode: GameMode;
  level: number;
  /** The current bracket match, when there is one. */
  bracket: CurrentMatch | null;
  /** Bot names are only asked for sides that are bots. */
  botName(side: 0 | 1): string;
  /** Names typed or kept for the two local players. */
  playerNames: readonly [string, string];
  /** The signed-in profile, shown as player one versus a bot. */
  profile: Profile | null;
  profileAt(side: number): Profile | null;
  profileById(ref: CurrentMatch['a']['profileId']): Profile | null;
  /** Experience of a profile, for its level suffix. */
  xp(profileId: string): number;
}

/** The two sides of the header, as the labels render them. */
export function setupSides(src: SideSources): [Participant, Participant] {
  const human = (name: string, p: Profile | null): Participant => ({ kind: 'human', name, country: p ? p.country : null, level: p ? levelFor(src.xp(p.id)) : null });
  const bots = src.mode === 'bots', bot0 = bots, bot1 = src.mode === 'bot' || bots;
  const tn = src.bracket;
  const side0: Participant = tn ? human(tn.a.name, src.profileById(tn.a.profileId))
    : bot0 ? { kind: 'bot', name: src.botName(0), difficulty: src.level }
      : human((src.profile && src.mode === 'bot') ? src.profile.name : src.playerNames[0], src.profileAt(0));
  const side1: Participant = tn ? human(tn.b.name, src.profileById(tn.b.profileId))
    : bot1 ? { kind: 'bot', name: src.botName(1), difficulty: src.level }
      : human(src.playerNames[1], src.profileAt(1));
  return [side0, side1];
}

export interface SetupViewFacts extends SetupFacts {
  paused: boolean;
  purist: boolean;
  sides: readonly [Participant, Participant];
  colors: readonly [string, string];
  bracketColors: readonly [string, string] | null;
}

export interface SetupView {
  layout: SetupLayout;
  policy: LabelPolicy;
  botVs: boolean;
  colors: readonly [string, string];
  soloProfile: Profile | null;
  headerKey: TextKey;
  playKey: TextKey;
}

/** Presentation decisions only: no DOM, translation state, lookups or session writes. */
export function setupView(f: SetupViewFacts): SetupView {
  const humans = f.sides.filter(p => p.kind === 'human');
  return {
    layout: setupLayout(f),
    policy: { showLevel: visibleFeatures(f).progression, showIdentity: showLocalIdentity(f.mode, humans.map(p => p.level !== null)) },
    botVs: f.mode === 'bots' || f.mode === 'bot',
    colors: f.bracketColors ?? f.colors,
    soloProfile: f.mode === 'bot' ? f.profile : null,
    headerKey: f.paused ? 'menu.setup.headerPause' : 'menu.setup.header',
    playKey: f.paused ? 'menu.setup.resume' : 'menu.setup.kickoff',
  };
}

/** The session values the setup screen settles on entry; drawing it only reads them. */
export interface SetupSession {
  mode: GameMode;
  profile: Profile | null;
  playerNames: string[];
  playerColor: string;
  botColorChoice: string;
}

/**
 * The one write step of the setup screen (#2217): run it on entry, before the render, never from the render.
 * Local coop takes names and colours from the chosen profiles; versus a bot the profile is the player and the bot colour
 * is random. Running it twice in a row writes the same values.
 */
export function prepareSetup(s: SetupSession, f: { twoHumans: boolean; bracketMatch: boolean; applyCoopProfiles(): void }): void {
  if (f.twoHumans && !f.bracketMatch) f.applyCoopProfiles();
  if (s.mode !== 'bot') return;
  if (s.profile) { s.playerNames[0] = s.profile.name; s.playerColor = s.profile.color; }
  s.botColorChoice = 'random';
}

/**
 * Evaluate after the screen's device controls, which can synchronize current assignments. `padClaim` (#2571): the
 * setup shows an open pad side claim; it blocks the start after every device conflict.
 */
export function setupConflict(f: {
  mode: GameMode; twoHumans: boolean; paused: boolean;
  devices: readonly Device[]; environment: InputEnvironment; padClaim?: boolean;
}): InputConflict | null {
  if (!f.twoHumans || (f.paused && f.mode !== '2p')) return null;
  return inputConflict(f.devices, f.environment) ?? (f.padClaim && !f.paused ? 'pad-claim' : null);
}

/** The pad side claim (#2571) shows in an unlocked local two-player setup with both players on pads and two pads connected. */
export function padClaimShown(f: { mode: GameMode; paused: boolean; devices: readonly Device[]; gamepads: number }): boolean {
  return f.mode === '2p' && !f.paused && f.devices[0] === 'gamepad' && f.devices[1] === 'gamepad' && f.gamepads >= 2;
}
