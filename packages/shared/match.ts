// The canonical match boundary for the server (#1078): the same deterministic sim and reward rules as the client, with their
// version id. Re-exports only; the code stays in the client's src/profile/canonical-match.ts, src/sim and the input body grammar in src/storage/input-body.ts, esbuild bundles it.
export { CANONICAL_VERSION, ECONOMY_VERSION, SIM_VERSION, gameResultOf, idleSides, matchResultOf, newProfileStats, resimulate, settleSide, settleVerified, startResimulation } from '../../src/profile/canonical-match';
export type { Activity, CanonicalOutcome, FinishedMatch, Mark, PlayedMatch, Resimulation, SettleContext, VerifiedFacts } from '../../src/profile/canonical-match';
// The online AFK rule the server applies to an agreed idle log (#1078 slice 3), the same function the client ends a match with.
export { decideAfk, untouched } from '../../src/sim/afk-decision';
export type { AfkBasis, AfkEvidence, AfkOutcome } from '../../src/sim/afk-decision';
export type { FramePair, InputLog, ReplayHead, ReplayRules } from '../../src/sim/replay';
export { LIVE_INPUT_BOUNDS, MAX_TICKS, encodeInputBody, inputFrames, scanInputBody } from '../../src/storage/input-body';
export type { InputFrame } from '../../src/sim/types';
export { CUSTOM_CHOICES, ONLINE_LEVEL, speedFactor } from '../../src/config/rules';
// The podium rule of a Custom tournament (#1667 D1): the server refuses a registration the client would not pay.
export { PRIZE_MIN_POINTS, podiumCounts } from '../../src/config/rules';
export { DIFF } from '../../src/config/difficulty';
// Bot personalities (#1724): the ticket route admits only an id the client's table knows.
export { isBotPersonality } from '../../src/config/bot-personality';
// The career ladder (#1725): the ticket route checks a career ticket against the opponent's record and the account's step.
export { CAREER_LENGTH, careerIndex, careerOpponent } from '../../src/data/career';
export type { CareerOpponent } from '../../src/data/career';
export { careerAdvance, clampCareerStep } from '../../src/profile/career';
// The frame record the server digest and chain of an input log hash, the client's chain too, so two encodings of the same frames digest alike.
export { FRAME_RECORD_BYTES, writeFrameRecord } from '../../src/sim/input-record';
// Server quests (#1345): the client's quest assignment and credit reducers, the inventory they draw from and the codecs that
// read a profile's stored documents, so the server assigns and credits exactly as the client does.
export { activateQuests, claimQuest, settleQuestMatch } from '../../src/profile/quest-model';
export { calendarAt } from '../../src/profile/quest-calendar';
export { questClaimable, questEnded, questEventAt } from '../../src/profile/quest-catalogue';
export { questInventory } from '../../src/profile/quest-inventory';
export { parseQuestState } from '../../src/storage/quest-codec';
export { decodeProfiles } from '../../src/storage/profile-codec';
export { decodeStats } from '../../src/storage/stats-codec';
export type { QuestInventory, QuestMatchCapture, QuestMatchResult, QuestState } from '../../src/config/quests';
// Account equipment follows server ownership only while the economy fence is live.
export { FREE_ITEMS, colorItemId } from '../../src/data/items';
export { defaultSkinRef } from '../../src/config/skin';
// The public profile (#2325 T2) replaces a published colour or ball the profile does not own with the client's own defaults.
export { DEFAULT_COLOR } from '../../src/data/colors';
export { DEFAULT_BALL } from '../../src/config/balls';
export type { CosmeticItem } from '../../src/data/items';
// The shop's sale catalogue and calendar (#1344): the server prices purchases from the client's own catalogue and version.
export { RARITY_LEVEL, gateLevelOf, setGateLevel } from '../../src/data/rarity';
export { CATALOGUE_VERSION, saleCatalogue } from '../../src/profile/shop';
// Cosmetic sets (#1433): part of the versioned sale catalogue; the server prices a set with the client's own rule.
export { COSMETIC_SETS } from '../../src/data/cosmetic-sets';
export type { CosmeticSet } from '../../src/data/cosmetic-sets';
export { setPrice } from '../../src/profile/cosmetic-sets';
export { activeSeasons } from '../../src/data/seasons';
export type { SeasonId } from '../../src/data/seasons';
// Achievement claims (#1409): the client's tier table, reached tier and tier gold, so the server books a claim with the same numbers.
export { ACH_TIERS, achTier, achTierGold, ownedCounts } from '../../src/data/achievement-tiers';
export type { AchievementTiers } from '../../src/data/achievement-tiers';
// The tournament podium (#1346 T6): the server books the winner's award with the client's own rule.
export { levelRewards, tournamentAward } from '../../src/profile/economy';
// The save fence keeps client-granted milestone cosmetics, including hats earned at their original thresholds (#2324).
export { LEGACY_MILESTONE_LEVELS } from '../../src/data/level-rewards';
export { milestoneItemsUpTo } from '../../src/profile/economy';
// The reconciliation report (#1513) puts the level gold of the server's XP into the client's own level frame.
export { levelFor } from '../../src/profile/level';
