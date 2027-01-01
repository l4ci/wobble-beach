export const KEYS = {
  replays: 'bv.replays',
  replaysPending: 'bv.replays.pending',
  replay: (id: string) => `bv.replay:${id}`,
  /** Temporary filler held while a replay is written, so profile saves keep headroom; never meaningful data. */
  replaysReserve: 'bv.replays.reserve',
  settings: 'bv.settings',
  tourPlayers: 'bv.tourPlayers',
  /** Identity list (Profile[]); written by saveProfiles and by the one-time migration (commit marker). */
  identities: 'bv.identities',
  activeProfile: 'bv.activeProfile',
  stats: (id: string) => `bv.stats.${id}`,
  /** Read-only migration sources; never written, stripped or removed (a reverted build still reads them). */
  nestedProfiles: 'bv.profiles',
  legacyProfile: 'bv.profile',
  streak: (level: number) => `bv.streak.${level}`,
  /** Sync outbox (dirty documents); device-local metadata, never synced itself. */
  sync: 'bv.sync',
  /** Device secret for the cloud API (app/ owns it); losing it means a new device and a fresh seed. */
  syncToken: 'bv.sync.token',
  /** Cache of the server's economy per account and profile (#1346); device-local, never synced, no `bv.stats.` shape. */
  economy: 'bv.economy.v1',
  /** Match results waiting for the server (#1346); device-local, never synced. */
  results: 'bv.results.v1',
  /** Economy commands sent or about to be sent, with their request ids (#1346 slice 4); device-local, never synced. */
  economyCommands: 'bv.economyCommands.v1',
  /** Invite link code `{ code, at }` until the guest device handed it to the server (#1703); device-local, never synced. */
  referral: 'bv.referral.v1',
  /** Presence pass requests and reconnect backoff `{ sent, fails, next }` (#2327); device-local, never synced. */
  presence: 'bv.presence.v1',
  /** How often messages were offered `{ n, request }` (#3210); device-local, never synced. */
  pushAsked: 'bv.pushAsked.v1',
  pushRoom: 'bv.pushRoom.v1',
  /** The open bot match of each profile, as far as it was played (#2407); device-local, never synced. */
  openMatch: 'bv.openMatch.v1',
  /** The running online match, for a page that was closed or crashed (#2964, `game/online-return.ts`); device-local, never synced, gone with the match. */
  onlineReturn: 'bv.onlineReturn.v1',
  /** The running Bonus Run of each profile (#2976, `storage/bonus-run`); device-local, never synced. */
  bonusRun: 'bv.bonusRun.v1',
  /** The ranked mode this device played last, `classic` or `turbo` (#2926); device-local, never synced. */
  rankedMode: 'bv.rankedMode.v1',
  /** Measurements of the last online match (#2967), only while Performance overlay is on; device-local, never synced. */
  perfHistory: 'bv.perfHistory.v1',
  /** This device's opinion on the playtest moves, its random number and the finished matches (#2982); device-local, never synced. */
  playtest: 'bv.playtest.v1',
  /** Finished matches and the day of the last question for a rating (#3096, `app/rating-ask.ts`); device-local, never synced. */
  ratingAsk: 'bv.ratingAsk.v1',
  /** Own places of the touch controls (#3247, `storage/touch-layout-codec.ts`); device-local, never synced or exported. */
  touchLayout: 'bv.touchLayout.v1',
  /** Profile switch and input choices whose save has not landed yet (#2920, see `ChoiceJournal`); device-local, never synced. */
  choicePrefix: 'bv.choice.',
  choiceActive: 'bv.choice.active',
  choiceInput: (inputKey: string) => `bv.choice.input.${inputKey}`,
} as const;
