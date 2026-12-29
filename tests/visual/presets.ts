// localStorage presets seed the current save schema through `seedSave` (keys from `src/storage/keys.ts`, values from the codecs).
// Legacy global ballChoice values are retained as input and ignored by current equipment.

import { NEWS, PLAYTEST_NEWS_ID, type NewsEntry } from '../../src/data/news';
import { COSMETIC_SETS } from '../../src/data/cosmetic-sets';
import { editProfiles, seedSave, type SeedProfile } from './seed-save';

/**
 * The news badge in the menu shows the unread posts. A new entry in `src/data/news.ts` must not move the references, so
 * the presets mark every post except the newest `NEWS_UNREAD` as read, in the shape the product stores (`newsRead` of
 * `bv.settings`). The badge keeps showing this number however long the list grows (8 is what the references were taken with).
 * Only scenarios whose subject is the news itself (the news overlay) follow the list.
 */
export const NEWS_UNREAD = 8;
/** Ids the presets store as read for a news list: everything but its newest `NEWS_UNREAD` posts. */
export const presetNewsRead = (entries: readonly NewsEntry[]): string[] =>
  entries.slice(0, Math.max(0, entries.length - NEWS_UNREAD)).map(e => e.id);
/** The playtest entry (#3082) counts as read too, so a playtest that starts or ends moves no badge. The entry itself still shows in `news-overlay`. */
export const PRESET_NEWS_READ = [...presetNewsRead(NEWS), PLAYTEST_NEWS_ID];

/** Fully unlocked wardrobe for behavior specs whose subject is buying or browsing the whole catalogue. */
export function unlockedWardrobe(preset: Readonly<Record<string, string>>): Record<string, string> {
  return editProfiles(preset, profile => ({ ...profile, stats: { ...(profile.stats as object), xp: 84100 } }));
}

const profile: SeedProfile = {
  id: 'prof0001',
  name: 'Volker',
  color: 'Blau',
  device: 'auto',
  ball: 2,
  country: 'DE',
  stats: {},
  skin: { id: 'bumps', parts: ['sunglasses'] },
};

const FX_OFF = { gimmicks: false, clouds: false, sun: false, sea: false, shadows: false, particles: false, fps: false };
/** Sky, sea and shadows on (daytime scenarios); gimmicks and particles stay off because they depend on time and randomness. */
const FX_SCENERY = { ...FX_OFF, clouds: true, sun: true, sea: true, shadows: true };
const FX_GIMMICKS = { ...FX_SCENERY, gimmicks: true };

function settings(mode: 'bot' | '2p' | 'bots' | 'tournament', ballChoice = 2, purist = false, fx = FX_OFF, beach = false): string {
  return JSON.stringify({
    level: 1,
    setsMode: 1,
    turbo: false,
    devs: mode === '2p' ? ['wasd', 'arrows'] : ['auto', 'arrows'],
    playerColor: 'Orange',
    botColorChoice: 'Blau',
    muted: true,
    vibration: false,
    touchFixed: false,
    touchAutoHide: true,
    purist,
    fullscreenOffered: true, // ordinary scenarios model a returning device; fullscreen.spec.ts covers its first offer
    fx,
    newsRead: PRESET_NEWS_READ,
    mode,
    playerNames: ['Volker', 'Gast'],
    tourFormat: 'single',
    ballChoice,
    coopProf: ['__active', null],
    custom: { on: beach, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3, net: 1, bounce: 1, blob: 1 },
  });
}

const withProfile = (mode: 'bot' | '2p' | 'bots' | 'tournament', p: SeedProfile = profile, ballChoice = 2, purist = false): Record<string, string> =>
  seedSave({ settings: settings(mode, ballChoice, purist), profiles: [p], activeId: profile.id });

/** Account save documents the Konto scenarios serve and seed (valid against the sync document codecs). */
export const kontoDocs = (name: string, games: number, wins: number, xp: number) => [
  { key: 'profile:p1', body: { id: 'p1', name, color: 'Orange', ball: 0, country: 'DE', device: 'tilt', inventory: ['plain'], skin: { id: 'plain', parts: [] } }, updatedAt: 1 },
  { key: 'stats:p1', body: { games, wins, xp }, updatedAt: 1 },
];
/** The same account with a second profile. */
export const twoKontoDocs = [...kontoDocs('Volker', 80, 41, 900),
  { key: 'profile:p2', body: { id: 'p2', name: 'Gast', color: 'Blau', ball: 0, country: 'FR', device: 'auto', inventory: ['plain'], skin: { id: 'plain', parts: [] } }, updatedAt: 1 },
  { key: 'stats:p2', body: { games: 12, wins: 5, xp: 150 }, updatedAt: 1 },
];
const accountRoot = JSON.stringify({
  version: 1, scope: 'acc1', epoch: 1, holdGuest: true, guestLinked: true, disabled: false,
  accounts: { acc1: { collection: kontoDocs('Volker', 80, 41, 900), base: kontoDocs('Volker', 80, 41, 900), revision: 3, dirty: false, generation: 1, preferences: { version: 1, choices: {}, recovery: {}, deleted: [] }, activeId: 'p1', deviceToken: 'device-token', conflicts: [] } },
});

const twoAccountRoot = JSON.parse(accountRoot);
Object.assign(twoAccountRoot.accounts.acc1, { collection: twoKontoDocs, base: twoKontoDocs });

/** A signed-in device whose local progress moved on while the account save moved on elsewhere: the two saves differ. */
export const achievementRewardDocs = kontoDocs('Volker', 80, 20, 900).map(d => d.key === 'stats:p1' ? { ...d, body: { ...d.body, longestRally: 20, goldEarned: 600 } } : d);
const achievementRewardRoot = { ...JSON.parse(accountRoot), accounts: { acc1: { ...JSON.parse(accountRoot).accounts.acc1, collection: achievementRewardDocs, base: achievementRewardDocs } } };

export const conflictRewardTiers = { live: true, tiers: { games: 2, wins: 2 }, payableTiers: { games: 4, wins: 4 } };
const conflictRoot = JSON.stringify({
  version: 1, scope: 'acc1', epoch: 1, holdGuest: true, guestLinked: true, disabled: false,
  accounts: { acc1: { collection: kontoDocs('Volker', 90, 45, 950), base: kontoDocs('Volker', 80, 41, 900), revision: 3, dirty: true, generation: 1, preferences: { version: 1, choices: {}, recovery: {}, deleted: [] }, activeId: 'p1', deviceToken: 'device-token', conflicts: [] } },
});

const signedOutRoot = JSON.stringify({ version: 1, scope: null, epoch: 2, holdGuest: false, guestLinked: true, disabled: false, accounts: {}, signedOut: true });

const BASE_PRESETS: Record<string, Record<string, string>> = {
  empty: {},
  player: withProfile('bot'),
  playerHistory: { ...withProfile('bot'), 'bv.settings': JSON.stringify({ ...JSON.parse(settings('bot')), lastPlayedMode: 'tournament', playCounts: { bot: 3, online: 4, '2p': 12, tournament: 5, bots: 2, event: 8 } }) },
  metallicGold: {
    ...withProfile('bot', { ...profile, color: 'Gold', skin: { id: 'bumps', parts: ['cap:gold'] },
      inventory: ['bumps', 'color:Gold', 'color:Gelb', 'cap:gold', 'cap:gelb'], stats: { gold: 1500, goldEarned: 1500, xp: 20000 } }),
    'bv.settings': JSON.stringify({ ...JSON.parse(settings('bot')), botColorChoice: 'Gelb' }),
  },
  /** Snowman set with its colour and ball owned; the card previews all five parts (#1884). */
  playerSnowman: withProfile('bot', {
    ...profile,
    inventory: ['bumps', 'carrotnose', 'charcoaleyes', 'bobblebeanie', 'color:Schneemann', 'ball:snowball'],
  }),
  /** Complete wardrobe sets with partial Ninja/Rapper ownership, so only complete cards appear (#1976). */
  playerWardrobeSets: withProfile('bot', {
    ...profile,
    skin: { id: 'bumps', parts: ['cap:rot', 'sunglasses'] },
    inventory: ['bumps', 'plain', 'cap:rot', 'sunglasses', 'headband', 'santahat', 'santabeard', 'santaoutfit', 'elfhat', 'elfoutfit', 'sandcastlehat', 'bucketspadebelt', 'color:Sand', 'ball:beach'],
  }),
  /** Owned patterned sets remain visible independently of the acquisition calendar (#2251, #2291). */
  playerPatternSets: withProfile('bot', {
    ...profile,
    inventory: ['bumps', 'plain', 'sunglasses', ...COSMETIC_SETS.filter(set => ['leprechaun', 'easterbunny', 'gingerbread', 'frog', 'giraffe'].includes(set.id)).flatMap(set => set.items)],
  }),
  /**
   * A profile that has bought nothing (#2404): current format (no old-save upgrade grants worn parts or a legacy ball), only free
   * items, no worn part, 0 gold. The wardrobe shows the earn-gold hint below an unaffordable price.
   */
  playerUnbought: withProfile('bot', {
    ...profile, ball: 'ball:logo', ballEquipmentVersion: 2, skin: { id: 'bumps', parts: [] }, inventory: ['bumps'],
  }),
  playerInventory: withProfile('bot', {
    ...profile,
    skin: { id: 'bumps', parts: ['cap:rot', 'sunglasses'] },
    inventory: ['bumps', 'plain', 'cap', 'cap:rot', 'cap:gelb', 'headband', 'sunglasses', 'sunglasses:rosa', 'lei:lila'],
  }),
  /** All headwear owned: the wardrobe shows the six new hats side by side (#124). */
  playerHats: withProfile('bot', {
    ...profile,
    skin: { id: 'bumps', parts: ['wizard'] },
    inventory: ['bumps', 'napoleon', 'crown', 'pirate', 'bikehelmet', 'soldierhelmet', 'wizard'],
  }),
  /** 130 gold, sunglasses owned: wardrobe with affordable, too expensive and owned items. */
  playerGold: withProfile('bot', { ...profile, stats: { gold: 130, goldEarned: 130 } }),
  /** Ball style 13 (donut) fixed: the match draws one of the 8 new styles. */
  playerDonut: withProfile('bot', { ...profile, ball: 13 }, 13),
  /** Purist mode on, profile with skin, gold and XP: none of it may be visible (#81). */
  /** A device that already has a cloud device token: signed-in Konto states reach the save endpoints. */
  playerSynced: { ...withProfile('bot'), 'bv.sync.token': 'device-token' },
  /** Already linked to the account acc1: the Account window opens in the synced state. */
  // The account-conflict references show two achievement claims and no quest badge behind the dialog. Pin a live
  // economy before boot, then kontoApi serves the backing reward tiers; unknown reads must not race capture (#1871).
  playerConflict: { ...withProfile('bot'), 'bv.sync.token': 'device-token', 'bv.accounts.v1': conflictRoot,
    'bv.economy.v1': JSON.stringify({ version: 1, accounts: { acc1: { p1: { gold: 0, xp: 950, owned: [], revision: 1, quests: null } } } }) },
  playerAchievementRewards: { ...withProfile('bot'), 'bv.sync.token': 'device-token', 'bv.accounts.v1': JSON.stringify(achievementRewardRoot) },
  twoProfilesAccount: { ...withProfile('bot'), 'bv.sync.token': 'device-token', 'bv.accounts.v1': JSON.stringify(twoAccountRoot) },
  playerAccount: { ...withProfile('bot'), 'bv.sync.token': 'device-token', 'bv.accounts.v1': accountRoot },
  /** The session ended in an earlier visit: the device keeps only the sign-out mark of the account root. */
  playerSignedOut: { ...withProfile('bot'), 'bv.sync.token': 'device-token', 'bv.accounts.v1': signedOutRoot },
  /** 42 finished matches in an outfit: the statistics screen (#2881). `playerPurist` has none and shows its empty view. */
  playerPlayed: withProfile('bot', { ...profile, skin: { id: 'bumps', parts: ['cowboyhat', 'cowboyvest'] }, inventory: ['cowboyhat', 'cowboyvest'], stats: { games: 42, wins: 25, losses: 17, bestStreak: 6, points: 612, pointsAgainst: 540, touches: 1830, smashes: 96, longestRally: 17,
    botWins: [9, 6, 3], onlineWins: 5, tournaments: 3, tournamentWins: 1, seconds: 5400 } }),
  playerPurist: withProfile('bot', { ...profile, stats: { gold: 130, goldEarned: 130, xp: 400 } }, 2, true),
  twoPlayers: withProfile('2p'),
  /** Custom game with every rule changed from its default (#458 pause overview). */
  twoPlayersCustom: { ...withProfile('2p'), 'bv.settings': settings('2p').replace('"custom":{"on":false,"speed":1,"sets":1,"points":15,"deuce":true,"gravity":1,"ball":1,"touches":3,"net":1,"bounce":1,"blob":1}', '"custom":{"on":true,"speed":1.5,"sets":3,"points":21,"deuce":false,"gravity":0.7,"ball":1.6,"touches":99,"net":1,"bounce":1,"blob":1}') },
  /** Guest names that wrap to two lines in the HUD (#152). */
  twoLongNames: { ...withProfile('2p'), 'bv.settings': settings('2p').replace('["Volker","Gast"]', '["Maximilian Mustermann","Alexandra Beispiel"]') },
  /** Beach visitors and lighting scenarios explicitly select Beach. */
  twoPlayersGimmicks: { ...withProfile('2p'), 'bv.settings': settings('2p', 2, false, FX_GIMMICKS, true) },
  twoPlayersScenery: { ...withProfile('2p'), 'bv.settings': settings('2p', 2, false, FX_SCENERY, true) },
  /** Both sides with a profile: the match end shows two reward cards. */
  twoProfiles: {
    ...withProfile('2p'),
    'bv.settings': settings('2p').replace('["__active",null]', '["prof0001","prof0002"]'),
    ...seedSave({ profiles: [profile, { ...profile, id: 'prof0002', name: 'Gast', color: 'Orange', skin: { id: 'plain', parts: [] } }] }),
  },
  tournament: {
    ...withProfile('tournament'),
    'bv.tourPlayers': JSON.stringify([
      { name: 'Anna', color: 'Orange', device: 'wasd', profileId: null },
      { name: 'Ben', color: 'Blau', device: 'arrows', profileId: null },
      { name: 'Cleo', color: 'Pink', device: 'mouse', profileId: null },
      { name: 'Dirk', color: 'Grün', device: 'touch', profileId: null },
    ]),
  },
  /** Three players with a profile and an outfit, and a guest, for the wobbles on the podium (#2817). */
  tournamentPodium: {
    ...seedSave({ settings: settings('tournament'), activeId: profile.id, profiles: [
      { ...profile, name: 'Anna', color: 'Orange', skin: { id: 'bumps', parts: ['crown'] } },
      { ...profile, id: 'prof0002', name: 'Ben', skin: { id: 'bumps', parts: ['tophat', 'bowtie', 'blacksuit'] } },
      { ...profile, id: 'prof0003', name: 'Cleo', color: 'Pink', skin: { id: 'bumps', parts: ['cowboyhat', 'cowboyvest'] } },
    ] }),
    'bv.tourPlayers': JSON.stringify([
      { name: 'Anna', color: 'Orange', device: 'wasd', profileId: 'prof0001' },
      { name: 'Ben', color: 'Blau', device: 'arrows', profileId: 'prof0002' },
      { name: 'Cleo', color: 'Pink', device: 'mouse', profileId: 'prof0003' },
      { name: 'Dirk', color: 'Grün', device: 'touch', profileId: null },
    ]),
  },
};


/** A player with finished matches, whose signpost (#3083) has every board; the plain presets are new players with the quest board alone. */
export function playedPreset(preset = BASE_PRESETS.playerGold, careerStep = 0): Record<string, string> {
  return editProfiles(preset, p => ({ ...p, stats: { ...(p.stats as object), games: 12, wins: 7, losses: 5, careerStep } }));
}

/** Opt-in unlocked fixtures; original presets retain their low-level progression for other scenarios. */
export const PRESETS: Record<string, Record<string, string>> = {
  ...BASE_PRESETS,
  wardrobeGold: unlockedWardrobe(BASE_PRESETS.playerGold),
  wardrobeDonut: unlockedWardrobe(BASE_PRESETS.playerDonut),
  wardrobeInventory: unlockedWardrobe(BASE_PRESETS.playerInventory),
  wardrobeUnbought: unlockedWardrobe(BASE_PRESETS.playerUnbought),
  wardrobeHats: unlockedWardrobe(BASE_PRESETS.playerHats),
  wardrobeSets: unlockedWardrobe(BASE_PRESETS.playerWardrobeSets),
  wardrobeSnowman: unlockedWardrobe(BASE_PRESETS.playerSnowman),
  wardrobeMetallic: unlockedWardrobe(BASE_PRESETS.metallicGold),
  playerSignpost: playedPreset(),
};

/**
 * A preset whose player 1 uses `device` in a solo match. The game reads it from the profile's own choice; `settings.devs` counts
 * for two players only. Without a choice a desktop gets the mouse, and each click on the court then asks for a pointer lock.
 * Headless Chromium sometimes grants the lock and ends it at once, which pauses the match (#2849).
 */
export function withDevice(preset: Readonly<Record<string, string>>, device: 'wasd' | 'touch'): Record<string, string> {
  const settings = JSON.parse(preset['bv.settings']!);
  settings.inputPreferences = { version: 2, choices: { 'profile:prof0001': [device] }, recovery: {}, deleted: [] };
  return { ...preset, 'bv.settings': JSON.stringify(settings) };
}
