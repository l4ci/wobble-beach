import type { ViewZoomUi } from './contracts/view-zoom';
import type { FullscreenUi } from './contracts/fullscreen';
import type { ReferralOfferUi } from './contracts/referral-offer';
import type { BonusRunPorts } from './contracts/bonus-run';
import type { PlaytestPorts } from './contracts/playtest';
import type { TeamPorts } from './contracts/team';
import type { WeeklyEventPorts } from './contracts/weekly-event';
import type { OpenMatchPorts } from './contracts/open-match';
import type { HomeReturn, ScreenRouter } from './router';
import type { ProfileStats } from '../config/types';
import type { CareerPorts } from './screens/career-model';
import type { RecentUnlocks } from '../profile/recent-unlocks';
import type { ReplayDoc, ReplayVerdict } from '../storage/replay-codec';
import type { CloudPorts } from './contracts/cloud';
import type { ChallengesUi } from './contracts/challenges';
import type { TourInvitesUi } from './contracts/tour-invites';
import type { QuestUi } from './contracts/quests';
import type { ReplayViewerUi } from './contracts/replay';
import type { LiveWatchUi } from './contracts/live-watch';
import type { SpectatorsUi } from './components/spectator-choice';
import type { CupUi } from './contracts/online-tournament';
import type { PerfEntryUi } from './contracts/perf';
import type { SessionView, SessionQuery } from './contracts/session';
import type { UiActions, ProfileActions } from './contracts/actions';
import type { ScreenRegistry } from './contracts/screen-registry';
import type { DevicePorts, BindingPadPort, PadClaimPort } from './contracts/device';
import type { CosmeticSetUi, OutfitUi } from './contracts/cosmetic-sets';
import type { AchievementRewardsUi } from './contracts/achievement-rewards';

// The ports moved to their own modules (#2227); screens keep importing them from here.
export type { SessionView, SessionQuery, MatchOverview, MatchScore, MatchEnding, MatchParticipant } from './contracts/session';
export type { ProfileFrom, LeaderboardFrom, UiActions, ProfileActions } from './contracts/actions';
export type { ScreenRegistry } from './contracts/screen-registry';
export type { DevicePorts, BindingPadPort, PadClaimPort } from './contracts/device';
export type { CosmeticSetUi, OutfitUi } from './contracts/cosmetic-sets';
export type { AchievementRewardsUi } from './contracts/achievement-rewards';

export interface UiContext extends DevicePorts {
  fullscreen?: FullscreenUi;
  /** The question before an invite link's code is stored (#1806); the start menu shows it. */
  referralOffer?: ReferralOfferUi;
  /** Read-only server tiers for the claim view and the menu badge, one owner for both (#1950, app/achievement-rewards.ts). */
  achievementRewards?: AchievementRewardsUi;

  /** Canonical set list and purchase/wear actions. */
  sets?: CosmeticSetUi;
  /** The player's own sets (#2687). */
  outfits?: OutfitUi;
  quests?: QuestUi;
  weeklyEvent?: WeeklyEventPorts;
  /** The running playtest (#2982). Absent: none, and no entry. */
  playtest?: PlaytestPorts;
  /** Two against two on one device (#3000). Absent: no way in. */
  team?: TeamPorts;
  /** The solo run with bonuses (#2976). */
  bonusRun?: BonusRunPorts;
  /** The open bot match of the shown profile (#2407): the notice on the home screen and the locked tiles of the PLAY panel. Absent: none. */
  openMatch?: OpenMatchPorts;
  /** Starts a career match (#1725); absent, the career screen offers no Play. */
  career?: CareerPorts;
  replayViewer?: ReplayViewerUi;
  /** Running online matches of others (#2895). */
  live?: LiveWatchUi;
  /** Who may watch the private matches this player hosts; absent without `FRIENDS_CAN_WATCH`: the room then has no such setting. */
  spectators?: SpectatorsUi;
  /** The tournament between devices (#2892). */
  cup?: CupUi;
  /** Friends invited to its room; absent without accounts. */
  invites?: TourInvitesUi;
  /** The way to the last online match of the performance overlay (#2967). */
  perf?: PerfEntryUi;
  /** In-game zoom-out (#1559); absent hides nothing but disables the zoom entry. */
  viewZoom?: ViewZoomUi;
  replays: { share?(id: string): Promise<string>; list(): readonly ReplayDoc[]; /** Full re-simulation; only the final checksum decides, not the build stamp. */ verify(doc: ReplayDoc): ReplayVerdict; remove(id: string): boolean | Promise<boolean>; refresh?(): Promise<void>; source?(): 'account' | 'local'; signedIn?(): boolean; open?(doc: ReplayDoc): void; /** The latest finished match was refused by the store (size or storage limit). */ readonly refused?: boolean };
  /** Achievements reached this page session (memory only); the stats list shows them first from the pause menu. */
  recentUnlocks?: Pick<RecentUnlocks, 'ids'>;
  challenges?: ChallengesUi;
  /** Loads the late screens' styles, for a late part of an early screen (#3248). */
  lateStyles?(): Promise<void>;
  /** Every port bound to the account service; null without it (#2227). */
  cloud: CloudPorts | null;
  /** App-owned cadence; screens only consume it when the reminder becomes visible. */
  /** The stored stats of a profile plus the running game, as an unsaved copy; null when no game runs for it. */
  statsPreview?: { running(profileId: string): ProfileStats | null };
  accountNudge?: { readonly due: boolean; shown(): void };
  router: ScreenRouter;
  /** Back to the main menu, the play screen or the pause menu; the home title is restored only here (#1664). */
  home: HomeReturn;
  session: SessionView;
  query: SessionQuery;
  actions: UiActions;
  profileActions: ProfileActions;
  screens: ScreenRegistry;
  bindingPad: BindingPadPort;
  padClaim: PadClaimPort;
}
