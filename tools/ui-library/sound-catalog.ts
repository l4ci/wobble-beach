import type { Gap } from './types';
import * as sfx from '../../src/audio/sfx';
import { BEDS, createAmbience } from '../../src/audio/ambience';
import { CROWD_RECIPES, crowd, type CrowdMoment } from '../../src/audio/crowd';
import { gameSounds } from '../../src/audio/game-sounds';
import type { End } from '../../src/audio/match-sounds';
import { fetchRecording } from '../../src/audio/recordings';
import { ARENAS, type Arena } from '../../src/config/arenas';
import { UI_RECIPES, playUiSound, type UiSound } from '../../src/audio/ui-sounds';
import { RECORDED_LENGTH, REWARD_LENGTH, REWARD_RECIPES, playRewardSound, type RewardSound } from '../../src/audio/reward-sounds';
import { POINT_SOUND_STYLES, type PointSoundStyle } from '../../src/config/types';

/** One sound the page plays. `play` calls the game's own audio code; no synthesis value is copied here. */
export interface SoundEntry {
  /** Stable code; the page, the tests and bug reports use it. Never reuse a retired code. */
  code: string;
  group: 'ball' | 'player' | 'rally' | 'point' | 'end' | 'crowd' | 'background' | 'ui' | 'reward' | 'scenery';
  label: string;
  /** When the game plays it. */
  when: string;
  /** Audio exports this entry exercises, as `gameSounds.<name>`, `crowdSounds.<name>` (a key of `CROWD_RECIPES`), `backgrounds.<arena>` (a key of `BEDS`), `sfx.<name>`, `uiSounds.<name>` (a key of `UI_RECIPES`) or `rewardSounds.<name>` (a key of `REWARD_RECIPES`). */
  uses: string[];
  play: () => void;
}

/** Exports that are building blocks, not sounds of their own; each is played through the entries named. */
export const INTERNAL: Record<string, string> = {
  'sfx.refWhistle': 'takes an AudioContext and timing; it is the voice of pointSound (whistle) and jingle',
};

const ball = (code: string, label: string, when: string, uses: string[], play: () => void): SoundEntry => ({ code, group: 'ball', label, when, uses, play });
const scenery = (code: string, label: string, when: string, name: keyof typeof sfx & string): SoundEntry => ({
  code: `scenery.${code}`, group: 'scenery', label, when, uses: [`sfx.${name}`], play: sfx[name] as () => void,
});
const HIT = ['gameSounds.hitSound', 'sfx.thump'];
/** Menu sounds (#2299), on their own volume, from recordings once these are loaded (#2879); `when` names what plays each one in the game. */
const UI_WHEN: Record<UiSound, [string, string]> = {
  tap: ['Button press', 'The player presses any menu button, link, switch or chip (one delegated listener).'],
  tab: ['Tab change', 'The player changes the tab of a tab row, by click or arrow key.'],
  open: ['Panel open', 'A menu panel or a modal dialog opens; matched with the close, fits the 200 ms opening.'],
  close: ['Panel close', 'A menu panel or a modal dialog closes; the falling twin of the open sound, fits the 150 ms closing.'],
  equip: ['Equip', 'The player wears an item, a set or a random pick in the wardrobe.'],
  purchase: ['Purchase', 'A purchase in the shop is booked.'],
  error: ['Error', 'A warning toast shows: a refused or failed purchase, a load error.'],
};
/** Reward sounds (#2300), on the UI volume, from the smallest reward to the biggest; gold and level-up are recordings (#2879). The label carries the length. */
const REWARD_WHEN: Record<RewardSound, [string, string]> = {
  gold: ['Gold', 'Gold is paid: a claimed quest or achievement, the gold of a result board without a level-up.'],
  quest: ['Quest complete', 'A quest is finished and its gold waits for the claim.'],
  levelUp: ['Level up', 'The level number pops on the result board.'],
  item: ['Item unlocked', 'A milestone level grants an item on the result board.'],
  tournament: ['Tournament win', 'The finished tournament shows its podium.'],
};
const reward = (kind: RewardSound): SoundEntry => ({
  code: `reward.${kind.toLowerCase()}`, group: 'reward', label: `${REWARD_WHEN[kind][0]} (${Math.round({ ...REWARD_LENGTH, ...RECORDED_LENGTH }[kind] * 1000)} ms)`, when: REWARD_WHEN[kind][1],
  uses: [`rewardSounds.${kind}`], play: () => playRewardSound(kind),
});
const ui = (kind: UiSound): SoundEntry => ({ code: `ui.${kind}`, group: 'ui', label: UI_WHEN[kind][0], when: UI_WHEN[kind][1], uses: [`uiSounds.${kind}`], play: () => playUiSound(kind) });
const STYLE_LABEL: Record<PointSoundStyle, string> = { whistle: 'referee whistle', bell: 'bell', bubup: 'two-note bu-bup' };

const END_WHEN: Record<End, [string, string]> = {
  set: ['Set end', 'A set ends and the match goes on'], won: ['Match won', 'The match ends and nobody at this device lost'], lost: ['Match lost', 'The bot or the online opponent wins the match'],
};
/** The crowd (#2878): silent until its recordings are loaded, the same in every arena, never in the attract match. Applause dies down slowly (#2916). */
const people = (moment: CrowdMoment, label: string, when: string, big = false): SoundEntry => ({
  code: `crowd.${moment.toLowerCase()}${big ? '.big' : ''}`, group: 'crowd', label, when, uses: [`crowdSounds.${moment}`], play: () => crowd.react(moment, big),
});

const BED_WHAT: Record<Arena, string> = {
  beach: 'waves', city: 'a street', stadium: 'a stadium crowd', jungle: 'birds, insects and a waterfall', snow: 'wind in the firs and a thin cold whistle',
  canyon: 'dry wind, crickets and a far raven', lake: 'small waves, frogs and a wind chime', moon: 'the hum of the base, radio blips and singing ice', cove: 'a calm bay and two far gulls',
};
/** The arena backgrounds (#2880) of this page: the game's player, stopped after ten seconds. It starts four seconds before the loop point, so the loop is heard. */
export const backgrounds = {
  fetchBytes: fetchRecording as (url: string) => Promise<ArrayBuffer>,
  player: null as ReturnType<typeof createAmbience> | null,
  timer: 0,
  play(arena: Arena): void {
    this.stop();
    this.player ??= createAmbience({ fetchBytes: url => this.fetchBytes(url) });
    this.player.jumpBeforeLoop(4); this.player.want(BEDS[arena]);
    this.timer = window.setTimeout(() => { this.stop(); }, 10_000);
  },
  stop(): void { if (this.timer) window.clearTimeout(this.timer); this.timer = 0; this.player?.want(null); },
};
const background = (arena: Arena): SoundEntry => ({
  code: `background.${arena}`, group: 'background', label: `Background, ${arena}`, when: `A match in the ${arena} arena: ${BED_WHAT[arena]}. Plays ten seconds across the loop point.`,
  uses: [`backgrounds.${arena}`], play: () => { backgrounds.play(arena); },
});

export const SOUNDS: SoundEntry[] = [
  ball('hit.normal.s0', 'Normal hit, side 0', 'A player of side 0 touches the ball without a smash.', HIT, () => gameSounds.hitSound(0, false, 13.2)),
  ball('hit.normal.s1', 'Normal hit, side 1', 'A player of side 1 touches the ball without a smash.', HIT, () => gameSounds.hitSound(1, false, 13.2)),
  ball('hit.smash.s0', 'Smash, side 0', 'A player of side 0 smashes the ball.', HIT, () => gameSounds.hitSound(0, true, 20)),
  ball('hit.smash.s1', 'Smash, side 1', 'A player of side 1 smashes the ball.', HIT, () => gameSounds.hitSound(1, true, 20)),
  ball('hit.soft.s0', 'Soft touch, side 0', 'A soft touch at 0 world units per tick; the 12 dB mapping keeps its floor audible.', HIT, () => gameSounds.hitSound(0, false, 0)),
  ball('hit.fast.s0', 'Fast hit, side 0', 'A hit at 24 world units per tick; compare its loudness and pitch with the soft touch.', HIT, () => gameSounds.hitSound(0, false, 24)),
  ball('wall', 'Wall bounce', 'The ball bounces off the rubber wall.', ['gameSounds.wallSound'], () => gameSounds.wallSound()),
  ball('net', 'Net', 'The ball touches the net.', ['gameSounds.netSound'], () => gameSounds.netSound()),
  ball('ballsand', 'Ball in the sand', 'The ball lands in the sand and ends the rally. Silent until its recording is loaded.', ['gameSounds.sandSound'], () => gameSounds.sandSound()),
  ...([0, 1] as const).flatMap((side): SoundEntry[] => [
    { code: `jump.s${side}`, group: 'player', label: `Jump, side ${side}`, when: `The player of side ${side} jumps. Silent until its recording is loaded.`, uses: ['gameSounds.jumpSound'], play: () => gameSounds.jumpSound(side) },
    { code: `land.s${side}`, group: 'player', label: `Landing, side ${side}`, when: `The player of side ${side} lands in the sand. Silent until its recording is loaded.`, uses: ['gameSounds.landSound'], play: () => gameSounds.landSound(side) },
  ]),
  { code: 'countdown', group: 'rally', label: 'Countdown', when: 'The countdown before the first serve shows 2, or the countdown after a pause shows 3 or 2.', uses: ['gameSounds.countdownSound'], play: () => gameSounds.countdownSound(2) },
  { code: 'countdown.last', group: 'rally', label: 'Countdown, last step', when: 'The countdown shows 1; a little higher than the step before.', uses: ['gameSounds.countdownSound'], play: () => gameSounds.countdownSound(1) },
  { code: 'serve', group: 'rally', label: 'Serve', when: 'The countdown ends and the ball is served.', uses: ['gameSounds.serveSound'], play: () => gameSounds.serveSound() },
  ...POINT_SOUND_STYLES.map((style): SoundEntry => ({
    code: `point.${style}`, group: 'point', label: `Point, ${STYLE_LABEL[style]}`, when: `A point is scored, with the point sound set to ${style}.`,
    uses: ['gameSounds.pointSound'], play: () => gameSounds.pointSound(style),
  })),
  ...POINT_SOUND_STYLES.map((style): SoundEntry => ({
    code: `end.${style}`, group: 'end', label: `${style === 'whistle' ? 'Match won' : 'Set or match end'}, ${STYLE_LABEL[style]}`,
    when: `${style === 'whistle' ? END_WHEN.won[1] : 'A set or match ends'}, with the point sound set to ${style}.`,
    uses: ['gameSounds.matchEndSound', ...(style === 'whistle' ? ['sfx.jingle'] : [])], play: () => gameSounds.matchEndSound(style, 'won'),
  })),
  ...(['set', 'lost'] as const).map((end): SoundEntry => ({
    code: `end.whistle.${end}`, group: 'end', label: `${END_WHEN[end][0]}, ${STYLE_LABEL.whistle}`, when: `${END_WHEN[end][1]}, with the point sound set to whistle.`,
    uses: ['gameSounds.matchEndSound', 'sfx.jingle'], play: () => gameSounds.matchEndSound('whistle', end),
  })),
  people('point', 'Small cheer', 'A point is scored.'),
  people('point', 'Big cheer', 'A smash wins the point: about every second time, never on two points in a row.', true),
  people('set', 'Set end, small cheer', `${END_WHEN.set[1]}.`),
  people('set', 'Set end, big cheer', 'A smash wins the last point of a set; the same chance as for a point.', true),
  people('won', 'Match won, small cheer', `${END_WHEN.won[1]}.`),
  people('won', 'Match won, big cheer', 'A smash wins the match; the same chance as for a point.', true),
  people('lost', 'Match lost, sigh', `${END_WHEN.lost[1]}.`),
  people('matchPoint', 'Match point, ooh and clapping', 'MATCHPOINT appears: in the pause after a point, or with the first serve of a golden point match.'),
  ...ARENAS.map(background),
  ...(Object.keys(UI_RECIPES) as UiSound[]).map(ui),
  ...(Object.keys(REWARD_RECIPES) as RewardSound[]).map(reward),
  scenery('sand', 'Sand crunch', 'The player taps the sand.', 'sandCrunch'),
  scenery('splash', 'Splash', 'The player taps the sea, or the lighthouse keeper who fishes in the cove.', 'splash'),
  scenery('sun', 'Sun ding', 'The player taps the sun.', 'sunDing'),
  scenery('flag', 'Flag flap', 'The player taps a corner flag.', 'flagFlap'),
  scenery('gull', 'Gull cry', 'The player taps a gull.', 'gullCry'),
  scenery('tweet', 'Swallow tweet', 'The player taps a swallow.', 'tweet'),
  scenery('heron', 'Heron croak', 'The player taps a heron.', 'heronCroak'),
  scenery('crab', 'Crab clack', 'The player taps the crab.', 'crabClack'),
  scenery('bell', 'Bell ding', 'The player taps the sailboat.', 'bellDing'),
  scenery('ship', 'Ship horn', 'The player taps the cruise ship.', 'shipHorn'),
  scenery('whistle', 'Whistle', 'The player taps the rowing boat.', 'whistle'),
  scenery('seal', 'Seal snort', 'The player taps the seal.', 'sealSnort'),
  scenery('whale', 'Whale blow', 'The player taps the whale.', 'whaleBlow'),
  scenery('dolphin', 'Dolphin splash', 'The player taps the dolphin.', 'dolphinSplash'),
  scenery('post', 'Post knock', 'The player taps the net post.', 'postKnock'),
  scenery('cloud', 'Cloud fwump', 'The player taps a cloud.', 'cloudFwump'),
  scenery('cat', 'Cat purr', 'The player taps the cat on the roof of the City Court.', 'catPurr'),
  scenery('glass', 'Glass bell', 'The player taps the flower of the Moon Base.', 'glassRing'),
  scenery('dog', 'Prairie dog', 'The player taps a prairie dog that looks out in the Canyon.', 'dogWhistle'),
  scenery('cuckoo', 'Cuckoo', 'The player taps the shutters of the right chalet in the snow arena.', 'cuckooCall'),
  scenery('dragon', 'Dragon bubbles', 'The player taps the water lily on the lake before the dragon comes up.', 'dragonBubbles'),
];

export interface Sequence { id: string; label: string; steps: { at: number; code: string }[] }
/** Rally sequences. Codes `point` and `end` stand for the entry of the chosen style. */
export const SEQUENCES: Sequence[] = [
  { id: 'seq.hit-variants', label: 'Six equal-speed hits: timbre and jitter', steps: Array.from({ length: 6 }, (_, i) => ({ at: i * 0.4, code: 'hit.normal.s0' })) },
  { id: 'seq.resume', label: 'Countdown after a pause', steps: [{ at: 0, code: 'countdown' }, { at: 0.67, code: 'countdown' }, { at: 1.33, code: 'countdown.last' }] },
  { id: 'seq.countdown', label: 'Countdown and serve', steps: [{ at: 0, code: 'countdown' }, { at: 0.8, code: 'countdown' }, { at: 1.6, code: 'countdown' }, { at: 2.4, code: 'serve' }] },
  { id: 'seq.hit-hit-smash', label: 'Hit, hit, smash', steps: [{ at: 0, code: 'hit.normal.s0' }, { at: 0.6, code: 'hit.normal.s1' }, { at: 1.2, code: 'hit.smash.s0' }] },
  { id: 'seq.hit-wall-hit', label: 'Hit, wall, hit', steps: [{ at: 0, code: 'hit.normal.s0' }, { at: 0.5, code: 'wall' }, { at: 1.0, code: 'hit.normal.s1' }] },
  { id: 'seq.smash-net', label: 'Smash into the net', steps: [{ at: 0, code: 'hit.smash.s1' }, { at: 0.35, code: 'net' }] },
  { id: 'seq.smash-net-land', label: 'Smash, net and landing at once: must not clip', steps: [{ at: 0, code: 'hit.smash.s1' }, { at: 0, code: 'net' }, { at: 0, code: 'land.s1' }] },
  { id: 'seq.jump-smash-sand', label: 'Jump, smash, landing, ball in the sand', steps: [{ at: 0, code: 'jump.s0' }, { at: 0.35, code: 'hit.smash.s0' }, { at: 0.8, code: 'ballsand' }, { at: 0.95, code: 'land.s0' }] },
  { id: 'seq.point', label: 'Rally to a point', steps: [{ at: 0, code: 'serve' }, { at: 0.5, code: 'hit.normal.s0' }, { at: 1.1, code: 'hit.normal.s1' }, { at: 1.7, code: 'hit.smash.s0' }, { at: 2.3, code: 'point' }] },
  { id: 'seq.point-crowd', label: 'Smash, point and big cheer, then a hit during the cheer', steps: [{ at: 0, code: 'hit.smash.s0' }, { at: 0.4, code: 'ballsand' }, { at: 0.4, code: 'point' }, { at: 0.4, code: 'crowd.point.big' }, { at: 1.4, code: 'hit.normal.s1' }] },
  { id: 'seq.point-serve', label: 'Point and big cheer that dies down under the next serve and its first touches', steps: [{ at: 0, code: 'point' }, { at: 0, code: 'crowd.point.big' }, { at: 1.67, code: 'serve' }, { at: 2.05, code: 'hit.normal.s0' }, { at: 3, code: 'hit.normal.s1' }, { at: 3.9, code: 'hit.normal.s0' }] },
  { id: 'seq.match-point', label: 'Point, match point, serve and rally', steps: [{ at: 0, code: 'point' }, { at: 0, code: 'crowd.point' }, { at: 0.83, code: 'crowd.matchpoint' }, { at: 2.6, code: 'hit.normal.s0' }, { at: 3.4, code: 'hit.normal.s1' }] },
  { id: 'seq.match-won', label: 'Smash wins the match', steps: [{ at: 0, code: 'hit.smash.s0' }, { at: 0.5, code: 'end' }, { at: 0.5, code: 'crowd.won' }] },
  { id: 'seq.match-lost', label: 'The match is lost', steps: [{ at: 0, code: 'hit.smash.s1' }, { at: 0.5, code: 'end.whistle.lost' }, { at: 0.5, code: 'crowd.lost' }] },
  { id: 'seq.background', label: 'Beach background under a serve, two hits and a cheer', steps: [{ at: 0, code: 'background.beach' }, { at: 1.5, code: 'serve' }, { at: 2.3, code: 'hit.normal.s0' }, { at: 3.1, code: 'hit.normal.s1' }, { at: 3.9, code: 'point' }, { at: 3.9, code: 'crowd.point' }] },
  { id: 'seq.set-end', label: 'Last point and set end', steps: [{ at: 0, code: 'hit.smash.s0' }, { at: 0.4, code: 'net' }, { at: 1.0, code: 'point' }, { at: 2.0, code: 'end' }] },
  { id: 'seq.shop-visit', label: 'Shop visit: open, tab, buy, wear, refused, close', steps: [{ at: 0, code: 'ui.tap' }, { at: 0.6, code: 'ui.open' }, { at: 1.4, code: 'ui.tab' }, { at: 2.2, code: 'ui.purchase' }, { at: 3.2, code: 'ui.equip' }, { at: 4.0, code: 'ui.error' }, { at: 4.9, code: 'ui.close' }] },
  { id: 'seq.rewards', label: 'Rewards from the smallest to the biggest', steps: [{ at: 0, code: 'reward.gold' }, { at: 1.2, code: 'reward.quest' }, { at: 2.4, code: 'reward.levelup' }, { at: 4.2, code: 'reward.item' }, { at: 5.8, code: 'reward.tournament' }] },
];

/** Steps of a sequence with `point` and `end` resolved to the chosen style. */
export function sequenceSteps(seq: Sequence, style: PointSoundStyle): { at: number; code: string }[] {
  return seq.steps.map(s => (s.code === 'point' || s.code === 'end' ? { at: s.at, code: `${s.code}.${style}` } : s));
}

/** Every sound export of the audio modules, in `gameSounds.<name>` / `crowdSounds.<name>` / `backgrounds.<arena>` / `sfx.<name>` / `uiSounds.<name>` / `rewardSounds.<name>` form. */
export function liveSoundIds(): string[] {
  const ids = Object.keys(gameSounds).map(n => `gameSounds.${n}`);
  for (const name of Object.keys(CROWD_RECIPES)) ids.push(`crowdSounds.${name}`);
  for (const name of Object.keys(BEDS)) ids.push(`backgrounds.${name}`);
  for (const [name, value] of Object.entries(sfx)) if (typeof value === 'function') ids.push(`sfx.${name}`);
  for (const name of Object.keys(UI_RECIPES)) ids.push(`uiSounds.${name}`);
  for (const name of Object.keys(REWARD_RECIPES)) ids.push(`rewardSounds.${name}`);
  return ids;
}

export interface SoundGaps { missing: string[]; stale: string[]; duplicateCodes: string[] }

/** Compares the live exports with what the library lists. Pure, so a test can feed it a broken library. */
export function soundGaps(live: string[], entries: Pick<SoundEntry, 'code' | 'uses'>[], internal: Record<string, string>): SoundGaps {
  const liveSet = new Set(live), listed = new Set(entries.flatMap(e => e.uses));
  const seen = new Set<string>(), duplicateCodes: string[] = [];
  for (const e of entries) { if (seen.has(e.code)) duplicateCodes.push(e.code); seen.add(e.code); }
  return {
    missing: live.filter(id => !listed.has(id) && !(id in internal)),
    stale: [...listed, ...Object.keys(internal)].filter(id => !liveSet.has(id)),
    duplicateCodes,
  };
}

/** Shared by the catalog inspector and the static checker. Audio has its own export inventory. */
export function soundCoverageGaps(entries = SOUNDS, sequences = SEQUENCES): Gap[] {
  const gaps: Gap[] = [];
  const gap = (code: string, detail: string) => gaps.push({ kind: 'sound', key: `tools/ui-library/sound-catalog.ts#${code}`, detail });
  const sequenceIds = sequences.map(seq => ({ code: seq.id, uses: [] }));
  const { missing, stale, duplicateCodes } = soundGaps(liveSoundIds(), [...entries, ...sequenceIds], INTERNAL);
  for (const id of missing) gap(id, 'Add a playable entry or document the internal helper.');
  for (const id of stale) gap(id, 'This audio export no longer exists.');
  for (const code of duplicateCodes) gap(code, 'Sound and sequence codes must be unique.');
  const codes = new Set(entries.map(entry => entry.code));
  for (const seq of sequences) {
    if (!seq.steps.length) gap(seq.id, 'Add at least one step.');
    const used = new Set(POINT_SOUND_STYLES.flatMap(style => sequenceSteps(seq, style).map(step => step.code)));
    for (const code of used) if (!codes.has(code)) gap(seq.id, `Unknown sound ${code}`);
  }
  return gaps;
}
