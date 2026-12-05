/**
 * Menu, profile, setup and wardrobe contract: case id -> named states the menu/profile/setup/wardrobe catalog must declare.
 * Derived from the screens' real conditionals (main-menu.ts render(), match-setup.ts renderStep2(),
 * profile.ts tabs/delete group, inventory.ts buy bar). Registry cases are checked separately against
 * the live registries so a new colour/item/ball/country/achievement cannot be omitted.
 */
export const REQUIRED_CASES: Readonly<Record<string, readonly string[]>> = {
  // #1113: the scrolling panel body at the top, in the middle and at the end (scroll-fade.ts)
  'panel-fade': ['fade-top', 'fade-mid', 'fade-end'],
  // #1114: every control at 32px; the walk in interaction-polish.spec.ts measures them
  'controls-compact': ['buttons', 'chips', 'tabs', 'switch', 'help-button', 'close-x', 'range-number', 'swatches', 'long-label', 'select', 'select-focus', 'select-long', 'select-320'],
  'home-guest': ['profile-guest', 'inventory-locked', 'shop-hidden', 'gold-hidden', 'account-hidden'],
  'home-history-empty': ['history-empty'],
  'home-history-full': ['history-full'],
  'home-history-locked': ['history-locked'],
  'home-history-career': ['history-career'],
  'home-profile': ['profile-active', 'inventory-unlocked', 'shop-visible', 'quick-icons', 'gold-chip', 'purist-label-hidden'],
  'home-event': ['event-chip'],
  // features.ts: Purist hides inventory, replays and achievements docks and suppresses the account nudge
  'home-purist': ['purist-dock-reduced', 'account-nudge-suppressed', 'gold-hidden', 'purist-label'],
  // #m-shop1 shows for a profile outside Purist (#1061); guest and Purist keep it hidden; the m-shop screen is catalogued as shop-featured-*, shop-seasonal-* and shop-sets-*
  'home-account-signed-out': ['account-signed-out', 'account-nudge-shown', 'account-nudge-dismissed'],
  'home-account-signed-in': ['account-signed-in'],
  'mode-select': ['bot', 'bots', 'career', '2p', 'tournament', 'online-card'],
  // The career entry (#1725): complete career, and hidden in Purist.
  'mode-select-career-complete': ['career-complete'],
  'mode-select-purist': ['purist'],
  'mode-select-two-player-locked': ['2p-locked'],
  'quests-icons': ['matches', 'points', 'touches', 'wins', 'sets', 'smashes', 'dates', 'colors', 'levels', 'fallback'],
  'quests-help-standard': ['closed', 'open'], 'quests-help-turbo': ['closed', 'open'], 'quests-help-bot': ['closed', 'open'], 'quests-help-custom': ['closed', 'open'], 'quests-help-completed': ['closed', 'open'],
  'setup-bot': ['bot', 'profile-slot', 'guest-slot', 'regular-rules', 'setup-flow'],
  'setup-bots': ['bots'],
  'setup-local-two': ['local-two', 'slots', 'input-free', 'input-dropdown', 'input-open'],
  'setup-local-two-conflict': ['input-conflict', 'play-disabled'],
  'setup-tournament-match': ['tournament-match'],
  'setup-paused': ['paused-resume', 'locked-hint', 'close-to-pause', 'custom-locked'],
  'setup-custom-rules': ['custom-rules', 'points-open', 'gravity-open', 'locked-controls'],
  'setup-vs-bot-names': ['vs-name-line', 'vs-detail-line'],
  'setup-vs-two-names': ['vs-two-names'],
  'tournament-setup': ['default', 'populated', 'long-names', 'setup-flow'],
  'onboarding': ['start', 'login', 'mail-sent', 'code-wrong', 'code-expired', 'default', 'editing-draft', 'tilt-pending', 'tilt-denied'],
  'profile-settings': ['settings', 'tabs-hidden', 'delete-group', 'delete-left', 'next-milestone'],
  'profile-tabs': ['tabs-visible', 'settings', 'account'],
  'profile-board': ['board-visible', 'board-picker', 'board-help'], 'profile-board-hidden': ['board-hidden'], 'profile-board-loading': ['board-loading'], 'profile-board-error': ['board-error'], 'profile-board-signed-out': ['board-signed-out'],
  // #1699: the board country lock (note under the disabled select, toast on a refused board-profile choice).
  'profile-board-country-locked': ['country-locked', 'country-locked-toast'],
  // #1703: the invite tab (signed in, not Purist), its rows and states, and the reward toast that opens it.
  'profile-invite': ['tab-visible', 'link', 'empty'], 'profile-invite-rows': ['progress-0', 'progress-1', 'progress-2', 'progress-3', 'paid', 'deleted-name'],
  'profile-invite-loading': ['loading'], 'profile-invite-error': ['error'], 'profile-invite-signed-out': ['signed-out'], 'profile-invite-purist': ['purist'],
  'profile-invite-toast': ['reward', 'opens-tab'],
  'profile-purist': ['no-level-head', 'no-stats-button'],
  'profile-delete-confirm': ['idle', 'armed', 'ready', 'cancelled'],
  'stats-achievement-no-gold': ['no-gold', 'mixed-gold', 'unpaid-gold', 'next-tier-paid', 'next-tier-unpaid', 'reward-offline', 'reward-pending', 'reward-pending-offline'],
  'stats-stats': ['stats', 'tabs-visible'],
  'stats-icons': ['icon-net', 'icon-ball', 'icon-shield', 'icon-glass', 'icon-games', 'icon-wins', 'icon-losses', 'icon-rate', 'icon-streak', 'icon-points', 'icon-touches', 'icon-smash', 'icon-fault', 'icon-rally', 'icon-bot', 'icon-bracket', 'icon-clock', 'icon-coin',
    'stat-games', 'stat-wins', 'stat-losses', 'stat-streak', 'stat-winRate', 'stat-points', 'stat-touches', 'stat-smashes', 'stat-faults', 'stat-rally', 'stat-botWins', 'stat-tournaments', 'stat-time', 'stat-gold',
    'group-match', 'group-play', 'group-foe', 'group-time', 'groups'],
  'stats-achievements': ['achievements', 'tab-switch'],
  'stats-achievement-rows': ['row-locked', 'row-in-progress', 'row-done'],
  // #1406: claim button, tier amounts, unpaid lifetime gold, claim and focus hand-off; the pause preview never claims
  'stats-achievement-claim': ['row-claimable', 'tier-gold', 'unpaid', 'claimed', 'claim-focus', 'pause-no-claim'],
  'stats-achievement-claim-offline': ['claim-offline'],
  // #1406: the home Achievements entry counts open rewards; none claimable, no badge
  'home-ach-claims': ['claims-open', 'claims-server', 'claims-pending', 'claims-unpaid'],
  'home-gold-pending': ['gold-pending'],
  'home-ach-claims-none': ['claims-none'],
  'stats-purist': ['no-achievements-tab', 'ach-request-falls-back'],
  'stats-origin': ['from-menu', 'from-pause'],
  'stats-achievement-filter': ['filter-all', 'filter-done', 'filter-progress', 'filter-locked'],
  'stats-achievement-filter-empty': ['filter-empty'],
  'feedback-danger-link': ['link', 'box-open', 'final-ready', 'cancelled'],
  'credits': ['default'],
  'not-found': ['default'],
  'home-news': ['news-icon-badge'],
  'news': ['default', 'oldest-post', 'prev-disabled'],
  'news-newest': ['newest-post', 'next-disabled'],
  'news-steps': ['default'],
  'news-long': ['long-post'],
  'news-short': ['short-post'],
  // PR484: back button is a top .back.btn outside .actions
  'wardrobe-owned': ['owned', 'equipped', 'close-x'],
  'wardrobe-needs-connection': ['needs-connection'], 'wardrobe-buy-pending': ['buy-pending'],
  'wardrobe-preview-purchase': ['locked-preview', 'affordable', 'unaffordable', 'purchase-confirm', 'cancel', 'focus-returns-to-tile'],
  'wardrobe-footer-states': ['footer-equipped', 'footer-owned', 'footer-not-owned', 'footer-affordable', 'footer-too-expensive'],
  'wardrobe-colors': ['free:Orange', 'price:Pink', 'price:Gold'],
  'wardrobe-categories': ['ball', 'headShape', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body',
    // #1684: single items are bought in the wardrobe; every category shows locked tiles with prices.
    ...['color', 'ball', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'].map(c => `offer-${c}`)],
  'shop-featured-in-season': ['featured-tab', 'seasonal-chip', 'seasonal-apart', 'new-release', 'variants-bought', 'fully-owned-marked', 'no-category-chips'],
  'shop-seasonal-in-season': ['seasonal-tab', 'seasonal-offer', 'season-label', 'countdown'],
  'shop-featured-out-of-season': ['featured-tab', 'new-release', 'winter-absent', 'seasonal-chip-absent', 'variants-bought', 'fully-owned-marked'],
  'shop-selected': ['selected-tile', 'footer-buy'], 'shop-too-expensive': ['too-expensive'],
  'shop-variants-bought': ['variants-bought', 'colour-choice'], 'shop-all-owned': ['new-tab-kept', 'owned-marked'],
  // #1683: one selected-item bar for both screens, per content; an owned item leaves the shop, so only the wardrobe has owned and worn.
  'item-bar': ['part-colours', 'part-plain', 'colour', 'ball'].flatMap(content => [
    ...['buyable', 'too-dear', 'seasonal', 'offline'].map(state => `shop-${content}-${state}`),
    ...['buyable', 'too-dear', 'owned', 'worn', 'offline'].map(state => `wardrobe-${content}-${state}`),
  ]),
  // #1346 slice 4: the server owns the economy.
  'shop-overlapping-seasons': ['season-tabs', 'season-isolated', 'single-countdown'],
  'shop-needs-connection': ['needs-connection'], 'shop-buy-pending': ['buy-pending'], 'shop-sets-buy-pending': ['set-buy-pending'],
};
/** Registry case id -> the live registry whose every member must be a declared state of that case. */
export const REGISTRY_CASES = ['registry-colors', 'registry-balls', 'registry-items', 'registry-countries', 'registry-achievements', 'registry-devices'] as const;
