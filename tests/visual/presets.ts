// localStorage presets, written exactly as the legacy game writes them
// (saveSettings / saveProfile). Every preset that can start a match pins
// `ballChoice` to an integer: with a constant Math.random, 'random' makes
// pickBallStyle loop forever.

const profile = {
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
/** Himmel, Meer und Schatten an (Tageszeit-Szenarien); Gimmicks und Partikel bleiben aus, sie hängen von Zeit und Zufall ab. */
const FX_SCENERY = { ...FX_OFF, clouds: true, sun: true, sea: true, shadows: true };
const FX_GIMMICKS = { ...FX_SCENERY, gimmicks: true };

function settings(mode: 'bot' | '2p' | 'bots' | 'tournament', ballChoice = 2, purist = false, fx = FX_OFF): string {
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
    fx,
    mode,
    playerNames: ['Volker', 'Gast'],
    tourFormat: 'single',
    ballChoice,
    coopProf: ['__active', null],
    custom: { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3 },
  });
}

const withProfile = (mode: 'bot' | '2p' | 'bots' | 'tournament', p: object = profile, ballChoice = 2, purist = false): Record<string, string> => ({
  'bv.settings': settings(mode, ballChoice, purist),
  'bv.profiles': JSON.stringify([p]),
  'bv.activeProfile': profile.id,
});

export const PRESETS: Record<string, Record<string, string>> = {
  empty: {},
  player: withProfile('bot'),
  playerInventory: withProfile('bot', {
    ...profile,
    skin: { id: 'bumps', parts: ['cap:rot', 'sunglasses'] },
    inventory: ['bumps', 'plain', 'cap', 'cap:rot', 'cap:gelb', 'headband', 'sunglasses', 'sunglasses:rosa', 'lei:lila'],
  }),
  /** Alle Kopfbedeckungen besessen: die Umkleide zeigt die sechs neuen Hüte nebeneinander (#124). */
  playerHats: withProfile('bot', {
    ...profile,
    skin: { id: 'bumps', parts: ['wizard'] },
    inventory: ['bumps', 'napoleon', 'crown', 'pirate', 'bikehelmet', 'soldierhelmet', 'wizard'],
  }),
  /** 130 Gold, Sonnenbrille besessen: Shop mit kaufbaren, zu teuren und besessenen Items. */
  playerGold: withProfile('bot', { ...profile, stats: { gold: 130 } }),
  /** Ball-Stil 13 (Donut) fest gewählt: Spiel zeichnet einen der 8 neuen Styles. */
  playerDonut: withProfile('bot', profile, 13),
  /** Puristen-Modus an, Profil mit Skin, Gold und XP: nichts davon darf sichtbar sein (#81). */
  playerPurist: withProfile('bot', { ...profile, stats: { gold: 130, xp: 400 } }, 2, true),
  twoPlayers: withProfile('2p'),
  /** Gastnamen, die im HUD zweizeilig umbrechen (#152). */
  twoLongNames: { ...withProfile('2p'), 'bv.settings': settings('2p').replace('["Volker","Gast"]', '["Maximilian Mustermann","Alexandra Beispiel"]') },
  /** Wie twoPlayers, aber mit Himmel, Meer, Wolken, Sonne und Schatten (Tageszeit-Szenarien, #166). */
  twoPlayersGimmicks: { ...withProfile('2p'), 'bv.settings': settings('2p', 2, false, FX_GIMMICKS) },
  twoPlayersScenery: { ...withProfile('2p'), 'bv.settings': settings('2p', 2, false, FX_SCENERY) },
  /** Beide Seiten mit Profil: das Spielende zeigt zwei Belohnungskarten. */
  twoProfiles: {
    ...withProfile('2p'),
    'bv.settings': settings('2p').replace('["__active",null]', '["prof0001","prof0002"]'),
    'bv.profiles': JSON.stringify([profile, { ...profile, id: 'prof0002', name: 'Gast', color: 'Orange', skin: { id: 'plain', parts: [] } }]),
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
};
