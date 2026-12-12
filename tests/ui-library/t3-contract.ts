/**
 * Menu, profile, setup, stats, news, shop and wardrobe cases whose every declared state t3.spec.ts verifies from the frame DOM.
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
  // #m-shop1 shows for a profile outside Purist (#1061); guest and Purist keep it hidden; the m-shop screen is catalogued as shop-featured-*, shop-seasonal-* and shop-sets-*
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
  'player', 'leaderboard',
  // PR484: back button is a top .back.btn outside .actions
  'wardrobe-owned', 'wardrobe-needs-connection', 'wardrobe-buy-pending', 'wardrobe-preview-purchase', 'wardrobe-footer-states', 'wardrobe-colors',
  // #1684: single items are bought in the wardrobe; every category shows locked tiles with prices.
  'wardrobe-categories',
  'shop-featured-in-season', 'shop-seasonal-in-season', 'shop-featured-out-of-season', 'shop-selected', 'shop-too-expensive',
  'shop-variants-bought', 'shop-all-owned',
  // #1683: one selected-item bar for both screens, per content; an owned item leaves the shop, so only the wardrobe has owned and worn.
  'item-bar',
  // #1346 slice 4: the server owns the economy.
  'shop-overlapping-seasons', 'shop-needs-connection', 'shop-buy-pending', 'shop-sets-buy-pending',
];
/** Registry case id -> the live registry whose every member must be a declared state of that case. */
export const REGISTRY_CASES = ['registry-colors', 'registry-balls', 'registry-items', 'registry-countries', 'registry-achievements', 'registry-devices'] as const;
