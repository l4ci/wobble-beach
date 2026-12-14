/**
 * Menu, profile, setup, stats, news, wardrobe cases whose every declared state t3.spec.ts verifies from the frame DOM.
 * Ids only: the states live once, in the case declarations (`tools/ui-library/cases/*.decl.ts`), so a new state needs no edit here.
 * Registry cases are checked separately against the live registries so a new colour/item/ball/country/achievement cannot be omitted.
 */
export const T3_CASES: readonly string[] = [
  // #1113: the scrolling panel body at the top, in the middle and at the end (scroll-fade.ts)
  'panel-fade',
  // #1114: every control at 32px; the walk in interaction-polish.spec.ts measures them
  'controls-compact',
  'home-guest', 'home-history-empty', 'home-history-full', 'home-history-locked', 'home-history-career', 'home-profile', 'home-event',
  // features.ts: Purist hides inventory, replays and achievements docks and suppresses the account nudge
  'home-purist',
  'home-account-signed-out', 'home-account-signed-in',
  'mode-select',
  // The career entry (#1725): complete career, and hidden in Purist.
  'mode-select-career-complete', 'mode-select-purist', 'mode-select-two-player-locked',
  'quests-icons', 'quests-help-standard', 'quests-help-bot', 'quests-help-custom', 'quests-help-completed',
  'setup-bot', 'setup-bots', 'setup-local-two', 'setup-local-two-conflict', 'setup-tournament-match', 'setup-paused', 'setup-custom-rules',
  'setup-vs-bot-names', 'setup-vs-two-names', 'tournament-setup', 'onboarding',
  'profile-settings', 'profile-tabs', 'profile-board', 'profile-board-hidden', 'profile-board-loading', 'profile-board-error', 'profile-board-signed-out',
  // #1699: the board country lock (note under the disabled select, toast on a refused board-profile choice).
  'profile-board-country-locked',
  // #1703: the invite tab (signed in, not Purist), its rows and states, and the reward toast that opens it.
  'profile-invite', 'profile-invite-rows', 'profile-invite-loading', 'profile-invite-error', 'profile-invite-signed-out', 'profile-invite-purist',
  'profile-invite-toast', 'profile-purist', 'profile-delete-confirm',
  'stats-achievement-no-gold', 'stats-stats', 'stats-icons', 'stats-achievements', 'stats-achievement-rows',
  // #1406: claim button, tier amounts, unpaid lifetime gold, claim and focus hand-off; the pause preview never claims
  'stats-achievement-claim', 'stats-achievement-claim-offline',
  // #1406: the home Achievements entry counts open rewards; none claimable, no badge
  'home-ach-claims', 'home-gold-pending', 'home-ach-claims-none',
  'stats-purist', 'stats-origin', 'stats-achievement-filter', 'stats-achievement-filter-empty',
  'feedback-danger-link', 'credits', 'not-found',
  'home-news', 'news', 'news-newest', 'news-steps', 'news-long', 'news-short',
  // #2325: the public player profile in every state (public, private card, not found, loading, offline with Retry), and the leaderboard whose names link to it.
  'player', 'own-profile', 'leaderboard',
  // #2326: the friends list with its tabs, the shared player row, friend actions on a player page, the home tile and the allow-requests switch.
  'friends', 'player-row', 'player-friends', 'home-friends', 'profile-friend-requests',
  // PR484: back button is a top .back.btn outside .actions
  'wardrobe-owned', 'wardrobe-needs-connection', 'wardrobe-buy-pending', 'wardrobe-preview-purchase', 'wardrobe-footer-states', 'wardrobe-colors',
  // #1684: single items are bought in the wardrobe; every category shows locked tiles with prices.
  'wardrobe-categories', 'wardrobe-rarity-unlocked', 'wardrobe-rarity-locked', 'wardrobe-rarity-enabled',
  // #1683: one selected-item bar for showcase and category tabs.
  'item-bar', 'wardrobe-new', 'wardrobe-seasonal', 'wardrobe-season-overlap', 'wardrobe-sets', 'wardrobe-all-owned', 'wardrobe-no-new', 'wardrobe-no-new-season',
];
/** Registry case id -> the live registry whose every member must be a declared state of that case. */
export const REGISTRY_CASES = ['registry-colors', 'registry-balls', 'registry-items', 'registry-countries', 'registry-achievements', 'registry-devices'] as const;
