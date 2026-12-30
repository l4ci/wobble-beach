import { decl } from './feedback.decl';
export { order } from './feedback.decl';
import type { LibraryCase } from '../types';
import { specimen } from '../scaffold';
import { click, fastConfirm, until } from '../acts';
import { toastMatchStart } from '../../../src/ui/components/match-start-notice';
import { toastOpenMatchNotStored } from '../../../src/ui/components/open-match-notice';
import { toastPadFallback } from '../../../src/ui/components/pad-fallback-notice';
import { toastResultNotSaved } from '../../../src/ui/components/result-notice';
import { SETS_ICON } from '../../../src/ui/cosmetic-tiles';
import { t } from '../../../src/i18n';
import { itQuests } from '../../../src/i18n/lang/it/quests';
import { itLateScreens } from '../../../src/i18n/lang/it/late-screens';
import { itScreens } from '../../../src/i18n/lang/it/screens';

/**
 * The action notices show the Italian texts in every frame language (#2690): Italian has the widest finished-quest title and
 * load-failed title of the 8 languages, measured in Fredoka 700 15px (tests/ui-library/toast-longest-title.spec.ts re-measures
 * all 8 and fails when another language is wider). Beside the two buttons it is the case that needs the most lines.
 */
const WIDEST = {
  questReady: (n: number) => itQuests['quests.ready'].replace('{n}', String(n)),
  loadFailed: itScreens['screens.common.loadFailed'], loadRetry: itScreens['screens.common.loadRetry'],
  claim: itLateScreens['screens.common.noticeClaim'], retry: itScreens['screens.common.noticeRetry'],
} as const;

/** The refusal messages of a server command (#1346 slice 4), as app/profile-service.ts toasts them with the item as the second line. */
const COMMAND_TOASTS = {
  'needs-connection': 'screens.shop.needsConnection', 'stale-quote': 'screens.shop.staleQuote', 'out-of-season': 'screens.shop.outOfSeason',
  'not-booked': 'screens.shop.notBooked',
} as const;

/** Context only: every notice uses the production match-start helper. */
const TICKET_NOTICES = {
  'ticket-version': ['version-mismatch', false, 0],
  'ticket-refused': ['career-locked', false, 0],
  'ticket-offline': [undefined, false, 0],
  'ticket-busy': ['verifier-busy', true, 0],
  'ticket-blocked-refused': ['career-locked', true, 0],
  'ticket-server-error': ['unavailable', false, 0],
  'ticket-wait': ['rate-limited', true, 12_000],
  'ticket-career-wait': ['unavailable', true, 600_000],
} as const;

export const feedback: LibraryCase[] = [
  {
    ...decl('feedback-toast'), presentation: 'atom', title: 'Toast · compact notification stack', group: 'Feedback',
    description: 'Production toast() with an icon, title and optional second line. A gain toast shows the icon of the thing gained (achievement, quest, item category, set); a notice shows a warning or info mark. Three slots share one FIFO queue.',
    sources: [{ file: 'src/ui/components/toast.ts', symbol: 'toast', selector: '#toast / .toast-item' }, { file: 'src/styles/toast.css', symbol: 'production stylesheet', selector: '#toast' }],
    owners: ['global'],
    capabilities: 'Production four-second timers; click, Enter or Space dismisses a popup. A popup that offers an action (#2646) has an action button and a close button: only the action button runs the action, and each fixture button counts the runs in data-ran. Geometry fixtures may request hold-toasts=1 and release the canonical queue with Resume notification timers.',
    obligations: ['Court deferral and Lobby chrome clearance are exercised by browser integration tests. Match-end rewards use game-over-awards.'],
    expectations: [
      ...([['ticket-version', 'screens.menu.ticketVersionMismatch'], ['ticket-refused', 'screens.menu.ticketRefused'], ['ticket-offline', 'screens.menu.offlineNoReward'], ['ticket-busy', 'online.err.queue-full'], ['ticket-blocked-refused', 'screens.menu.ticketStartRefused'], ['ticket-server-error', 'screens.menu.ticketRefused']] as const).map(([kind, key]) => ({
        state: `${kind}-toast`, selector: '#toast.show .toast-item', text: () => t(key), act: () => click(`button[data-toast="${kind}"]`),
      })),
      ...([['ticket-wait', 12], ['ticket-career-wait', 600]] as const).map(([kind, seconds]) => ({
        state: `${kind}-toast`, selector: '#toast.show .toast-item', text: () => t('screens.menu.ticketWait', { seconds }), act: () => click(`button[data-toast="${kind}"]`),
      })),
      { state: 'pad-fallback-keyboard-toast', selector: '#toast.show .toast-item', text: () => t('screens.padFallback.sub', { device: '← ↑ →' }), act: () => click('button[data-toast="pad-fallback-keyboard"]') },
      { state: 'pad-fallback-pad-toast', selector: '#toast.show .toast-item', text: () => t('screens.padFallback.sub', { device: 'Xbox Wireless Controller' }), act: () => click('button[data-toast="pad-fallback-pad"]') },
      { state: 'text-toast', selector: '#toast.show .toast-item:not(.achtoast)', text: 'Wobble Beach', act: () => click('button[data-toast="text"]') },
      { state: 'achievement-toast', selector: '#toast.show .achtoast .tt', text: 'Achievement', act: () => click('button[data-toast="achievement"]') },
      // #1406: an unlock that pays names its reward; a claim confirms the gold.
      { state: 'reward-toast', selector: '#toast.show .achtoast .tn', text: () => t('screens.ach.rewardReady', { gold: 50 }), act: () => click('button[data-toast="reward"]') },
      { state: 'claimed-toast', selector: '#toast.show .achtoast .tt', text: () => t('screens.ach.claimedTitle', { gold: 70 }), act: () => click('button[data-toast="claimed"]') },
      { state: 'rarity-toast', selector: '#toast.show .achtoast .tt', text: () => t('rarity.unlocked', { name: t('rarity.shell') }), act: () => click('button[data-toast="rarity"]') },
      { state: 'level-required-toast', selector: '#toast.show .achtoast .tt', text: () => t('screens.shop.levelRequired', { n: 10 }), act: () => click('button[data-toast="level-required"]') },
      ...(['warning', 'purchase', 'purchase-set', 'quest'] as const).map(kind => ({ state: `${kind}-toast`, selector: '#toast .achtoast .ic svg[aria-hidden="true"]', act: () => click(`button[data-toast="${kind}"]`) })),
      // #1346 slice 4: the messages of a shop or claim command the server did not book (shown by app/profile-service.ts).
      ...(['needs-connection', 'stale-quote', 'out-of-season', 'not-booked'] as const).map(kind => ({
        state: `${kind}-toast`, selector: '#toast.show .achtoast .tt', text: () => t(COMMAND_TOASTS[kind]), act: () => click(`button[data-toast="${kind}"]`),
      })),
      { state: 'result-not-saved-toast', selector: '#toast.show .achtoast .tt', text: () => t('toast.resultNotSaved'), act: () => click('button[data-toast="result-not-saved"]') },
      // #2733: two refused writes of one match leave one notice; the production queue holds it back while the court shows.
      { state: 'match-not-stored-toast', selector: '#toast.show .toast-long:only-child .tt', text: () => t('screens.menu.openMatchNotStored'), act: () => click('button[data-toast="match-not-stored"]') },
      { state: 'merged-toast', selector: '#toast .toast-item:only-child .tt', text: () => t('screens.ach.claimedTitle', { gold: 70 }), act: () => click('button[data-toast="merged"]') },
      { state: 'three-stacked', selector: '#toast .toast-item:nth-child(3)', act: () => click('button[data-toast="stack"]') },
      { state: 'queue-draining', selector: '#toast .toast-item[data-title="Queued"]', act: async () => { click('button[data-toast="queue"]'); await until('#toast .toast-item[data-title="Queued"]'); } },
      { state: 'dismissed', selector: 'button[data-toast="text"]', absent: '#toast .toast-item', act: () => { click('button[data-toast="text"]'); click('#toast .toast-item'); } },
      // #2646: an offered action has its own button; the × closes and runs nothing, also for a merged group.
      { state: 'action-toast', selector: '#toast.show .toast-offer .toast-action', role: 'button', text: WIDEST.retry, act: () => click('button[data-toast="action"]') },
      { state: 'action-closed', selector: 'button[data-toast="action"][data-ran="0"]', absent: '#toast .toast-item', act: () => { click('button[data-toast="action"]'); click('#toast button.toast-close'); } },
      { state: 'action-run', selector: 'button[data-toast="action"][data-ran="1"]', absent: '#toast .toast-item', act: () => { click('button[data-toast="action"]'); click('#toast .toast-action'); } },
      { state: 'action-merged-toast', selector: '#toast.show .toast-offer:only-child .toast-action', role: 'button', text: WIDEST.claim, act: () => click('button[data-toast="action-merged"]') },
      { state: 'action-merged-closed', selector: 'button[data-toast="action-merged"][data-ran="0"]', absent: '#toast .toast-item', act: () => { click('button[data-toast="action-merged"]'); click('#toast button.toast-close'); } },
    ],
    async mount({ card }) {
      const [{ toast, holdToastTimers }, { unlockToastNote }] = await Promise.all([import('../../../src/ui/components/toast'), import('../../../src/ui/components/achievement-row')]);
      const root = specimen(card, 'toast()');
      const row = document.createElement('div'); row.className = 'row'; root.append(row);
      const held = new URLSearchParams(location.search).get('hold-toasts') === '1';
      let releaseHold: (() => void) | undefined;
      for (const [kind, label] of [['ticket-version', 'Show version mismatch'], ['ticket-refused', 'Show ticket refusal'], ['ticket-offline', 'Show offline start'], ['ticket-busy', 'Show blocked start'], ['ticket-blocked-refused', 'Show blocked final refusal'], ['ticket-server-error', 'Show unverified server-error start'], ['ticket-wait', 'Show rate-limit wait'], ['ticket-career-wait', 'Show career outage wait'], ['pad-fallback-keyboard', 'Show absent gamepad, keyboard'], ['pad-fallback-pad', 'Show absent gamepad, free pad'], ['text', 'Show toast'], ['achievement', 'Show achievement toast'], ['reward', 'Show reward ready'], ['claimed', 'Show claimed reward'], ['rarity', 'Show rarity unlocked'], ['level-required', 'Show level required'], ['warning', 'Show warning'], ['purchase', 'Show purchase'], ['purchase-set', 'Show set purchase'], ['quest', 'Show quest'], ['needs-connection', 'Show no connection'], ['stale-quote', 'Show stale prices'], ['out-of-season', 'Show out of season'], ['not-booked', 'Show not booked'], ['result-not-saved', 'Show result not saved'], ['match-not-stored', 'Show match not stored'], ['merged', 'Show merged rewards'], ['action', 'Show retry action'], ['action-merged', 'Show merged claim actions'], ['stack', 'Show three'], ['queue', 'Show queue']] as const) {
        const button = document.createElement('button'); button.className = 'chip'; button.textContent = label; button.dataset.toast = kind;
        button.addEventListener('click', () => {
          releaseHold?.(); releaseHold = undefined;
          // Every popup has one .toast-close: the × glyph inside a plain popup, the close button of one with an action. It runs no action.
          for (let el = document.querySelector<HTMLElement>('#toast .toast-close'); el; el = document.querySelector<HTMLElement>('#toast .toast-close')) el.click();
          const ran = () => { button.dataset.ran = String(Number(button.dataset.ran) + 1); };
          if (kind === 'action' || kind === 'action-merged') button.dataset.ran = '0';
          if (kind in TICKET_NOTICES) {
            const [refusal, blocked, wait] = TICKET_NOTICES[kind as keyof typeof TICKET_NOTICES];
            toastMatchStart(refusal, blocked, wait);
          }
          else if (kind === 'pad-fallback-keyboard') toastPadFallback([{ side: 1, device: 'arrows', pad: null }]);
          else if (kind === 'pad-fallback-pad') toastPadFallback([{ side: 0, device: 'gamepad', pad: 'Xbox Wireless Controller' }]);
          else if (kind === 'result-not-saved') toastResultNotSaved();
          else if (kind === 'match-not-stored') { let last = 0; for (const n of [1, 2]) { last = n; toastOpenMatchNotStored(() => last === n); } }
          else if (kind === 'text') toast('Wobble Beach · Your profile changes have been saved.');
          else if (kind === 'achievement') toast({ gain: 'achievement:trophy', title: 'Achievement', sub: 'Fixture' });
          else if (kind === 'reward') toast({ gain: 'achievement:trophy', title: 'Achievement', sub: 'Fixture', note: unlockToastNote(50) });
          else if (kind === 'claimed') toast({ gain: 'achievement:trophy', title: t('screens.ach.claimedTitle', { gold: 70 }), sub: 'Fixture' });
          else if (kind === 'rarity') toast({ gain: SETS_ICON, title: t('rarity.unlocked', { name: t('rarity.shell') }), sub: '' });
          else if (kind === 'level-required') toast({ notice: 'mark:warning', title: t('screens.shop.levelRequired', { n: 10 }), sub: 'Cap' });
          else if (kind === 'merged') for (const amount of [20, 50]) toast({ gain: 'achievement:trophy', title: t('screens.ach.claimedTitle', { gold: amount }), sub: 'Fixture', merge: { kind: 'gold-credit:fixture', amount, title: gold => t('screens.ach.claimedTitle', { gold }) } });
          else if (kind === 'action') toast({ notice: 'mark:warning', title: WIDEST.loadFailed, sub: WIDEST.loadRetry, action: { label: WIDEST.retry, run: ran } });
          else if (kind === 'action-merged') for (const sub of ['Wins', 'Points']) toast({ gain: 'quest:wins', title: WIDEST.questReady(5), sub, action: { label: WIDEST.claim, run: ran }, merge: { kind: 'quest-ready:fixture', amount: 5, title: WIDEST.questReady } });
          else if (kind === 'warning') toast({ notice: 'mark:warning', title: 'Not enough gold', sub: 'Cap' });
          // #1715: a purchase shows the icon of the bought item's category; a set shows the shop's Sets icon.
          else if (kind === 'purchase') toast({ gain: 'cosmetic:cap', title: 'Purchased', sub: 'Cap' });
          else if (kind === 'purchase-set') toast({ gain: 'achievement:hat', title: 'Purchased', sub: 'Santa set' });
          else if (kind === 'quest') toast({ gain: 'quest:wins', title: 'Quest complete', sub: 'Fixture' });
          else if (kind in COMMAND_TOASTS) toast({ notice: 'mark:warning', title: t(COMMAND_TOASTS[kind as keyof typeof COMMAND_TOASTS]), sub: 'Cap' });
          else for (const title of ['Achievement', 'Quest complete', 'Purchased', ...(kind === 'queue' ? ['Queued'] : [])]) toast({ gain: 'achievement:trophy', title, sub: 'Fixture' });
          if (held) releaseHold = holdToastTimers();
        }); row.append(button);
      }
      if (held) {
        const resume = document.createElement('button'); resume.className = 'chip'; resume.dataset.toastRelease = '';
        resume.textContent = 'Resume notification timers';
        resume.addEventListener('click', () => { releaseHold?.(); releaseHold = undefined; });
        row.append(resume);
      }
    },
  },
  {
    ...decl('feedback-spinner'), presentation: 'atom', atomLayout: 'single-sheet', cellHeight: 520, title: 'Spinner · main ball with rotating status line', group: 'Feedback',
    description: 'Real mountSpinner(): the main ball spins under a polite status line that rotates through loading.messages. Shown as the boot screen (sky) and as the dimmed in-game overlay used while an online match connects.',
    sources: [{ file: 'src/ui/components/spinner.ts', symbol: 'mountSpinner', selector: '.ws' }, { file: 'src/styles/spinner.css', symbol: 'production stylesheet', selector: '.ws / .ws-overlay' }, { file: 'index.html', symbol: 'boot loading screen', selector: '#boot-loading' }],
    owners: ['global', 'm-online-status'],
    capabilities: 'Production timers (a new line every 2.8 s); the spinner is mounted by the component, the boot copy in index.html is kept equal by a unit test.',
    obligations: ['The `prefers-reduced-motion` rule (no spin, slow pulse) is a media query: compare with the browser emulation, as for foundation-motion.', 'The inline boot copy in index.html and its removal on ready are covered by unit tests, not rendered here.'],
    expectations: [
      { state: 'boot-screen', selector: '#spin-boot .ws-ball .spin' },
      { state: 'in-game-overlay', selector: '#spin-overlay.ws-overlay .ws-msg span' },
      { state: 'announced-line', selector: '#spin-boot .ws-msg[role="status"][aria-live="polite"] span' },
      { state: 'ball-hidden', selector: '#spin-boot .ws-ball[aria-hidden="true"]' },
    ],
    async mount({ card }) {
      const { mountSpinner } = await import('../../../src/ui/components/spinner');
      const root = specimen(card, 'Spinner');
      const boot = document.createElement('div'); boot.id = 'spin-boot';
      boot.style.cssText = 'height:220px;display:grid;place-items:center;background:linear-gradient(#1b4fa8,#5fb6ff);border-radius:12px;margin-bottom:12px';
      const scene = document.createElement('div'); scene.style.cssText = 'position:relative;height:220px;border-radius:12px;overflow:hidden;background:linear-gradient(#5fb6ff 62%,#e6c98f 62%)';
      const overlay = document.createElement('div'); overlay.id = 'spin-overlay'; overlay.className = 'ws-overlay'; overlay.style.position = 'absolute';
      scene.append(overlay); root.append(boot, scene);
      mountSpinner(boot).start(); mountSpinner(overlay).start();
    },
  },
  {
    ...decl('feedback-start-wait'), presentation: 'atom', atomLayout: 'single-sheet', cellHeight: 360, title: 'Start wait · a match start waits for its ticket or the game view', group: 'Feedback',
    description: 'Real mountStartWait(): while a live start waits for its server ticket (at most LOCAL_TICKET_DEADLINE_MS, #1540), or a start waits for the game-view code (#2088: the first match of a visit, before the idle prefetch arrived), a layer takes input, Escape cancels immediately and a focused Cancel control appears after one second; the dimmed spinner fades in after a moment, so a quick answer shows nothing. No new text: the spinner lines are loading.messages. A failed game-view load takes the layer down and shows the load-failed toast of the lazy screens (app/load-failed.ts).',
    sources: [{ file: 'src/ui/components/start-wait.ts', symbol: 'mountStartWait', selector: '#start-wait' }, { file: 'src/styles/spinner.css', symbol: 'production stylesheet', selector: '.ws-wait' }],
    owners: ['global'],
    capabilities: 'Production layer and spinner; mounted in a positioned scene, as the game mounts it on the page. The start button under it only emits a fixture event.',
    obligations: ['LocalTickets.start owns the outcome: signed-in bots refuse without a fitting ticket; other modes can start with the no-reward notice (tests/unit/app/local-tickets-start.test.ts). The session facade blocks input meanwhile (tests/unit/app/local-tickets.test.ts).', 'The game-view wait, its cancel and its retry are the session facade\'s, tested in tests/unit/app/session-facade.test.ts.'],
    expectations: [
      { state: 'waiting', selector: '#fb-wait-scene #start-wait.ws-wait:not([hidden]) .ws-msg span' },
      { state: 'input-blocked', selector: '#fb-wait-scene #start-wait.ws-wait:not([hidden])', also: '#fb-wait-start' },
      { state: 'cancel-ready', selector: '#start-wait-cancel:not([hidden])', focused: true, act: () => until('#start-wait-cancel:not([hidden])') },
      { state: 'cancelled', selector: '#fb-wait-start', focused: true, absent: '#start-wait:not([hidden])', act: async () => { await until('#start-wait-cancel:not([hidden])'); click('#start-wait-cancel'); } },
    ],
    async mount({ card, emit }) {
      const { mountStartWait } = await import('../../../src/ui/components/start-wait');
      const root = specimen(card, 'mountStartWait()');
      const scene = document.createElement('div'); scene.id = 'fb-wait-scene';
      scene.style.cssText = 'position:relative;height:260px;border-radius:12px;overflow:hidden;background:linear-gradient(#5fb6ff 62%,#e6c98f 62%);display:grid;place-items:center;transform:translateZ(0)';
      scene.innerHTML = '<button id="fb-wait-start" class="primary" data-i18n="menu.setup.kickoff"></button>';
      root.append(scene);
      scene.querySelector('button')!.addEventListener('click', () => emit({ name: 'start.click' }));
      const start = scene.querySelector<HTMLButtonElement>('#fb-wait-start')!;
      start.focus();
      const wait = mountStartWait(scene, () => { wait.hide(); emit({ name: 'start.cancel' }); });
      wait.show();
    },
  },
  {
    ...decl('feedback-confirm'), presentation: 'atom', title: 'Destructive confirmation · cancel and countdown', group: 'Feedback',
    description: 'Real confirmButtons() markup in the replay row, wired with setupConfirm(): the red button arms a five second countdown, Cancel resets, and the final button only emits after the countdown ends.',
    sources: [{ file: 'src/ui/components/confirm.ts', symbol: 'confirmButtons / setupConfirm', selector: '-cancel / -go' }, { file: 'src/ui/screens/replays.ts', symbol: 'replayList', selector: '.replay-actions' }],
    owners: ['m-profile', 'm-replays'],
    capabilities: 'Production five second timer; the confirmed action only emits a fixture event.',
    obligations: ['Profile deletion in the real Profile screen is shown by profile-delete-confirm.', 'Replay deletion confirmation is shown by replays-list.'],
    expectations: [
      { state: 'idle', selector: '#fb-delete', absent: '#fb-delete[hidden]' },
      { state: 'armed-countdown', selector: '#fb-delete-go:disabled:not([hidden])', act: () => click('#fb-delete'), also: '#fb-delete-cancel' },
      { state: 'confirm-ready', selector: '#fb-delete-go:not(:disabled):not([hidden])', act: async () => { click('#fb-delete-cancel'); await fastConfirm('#fb-delete'); } },
    ],
    async mount({ card, emit }) {
      const { confirmButtons, setupConfirm } = await import('../../../src/ui/components/confirm');
      const root = specimen(card, 'confirmButtons() + setupConfirm()');
      const actions = document.createElement('div'); actions.className = 'row replay-actions';
      actions.innerHTML = confirmButtons('fb-delete', 'screens.replays.delete', 'replay-delete');
      root.append(actions);
      setupConfirm('fb-delete', 'screens.replays.deleteGo', () => emit({ name: 'confirm.go' }));
    },
  },
  {
    ...decl('feedback-danger-link'), presentation: 'atom', title: 'Danger link · expandable confirmation box', group: 'Feedback',
    description: 'Real dangerAsk() markup wired with setupConfirm({ box }): the button with red text expands to one sentence plus Cancel and the disabled final button; the final button turns active after the countdown, Cancel collapses the box and returns focus to the link.',
    sources: [{ file: 'src/ui/components/confirm.ts', symbol: 'dangerAsk / setupConfirm', selector: '.danger / .dzbox' }, { file: 'src/ui/screens/profile.ts', symbol: 'pf-del', selector: '#pf-del-box' }, { file: 'src/ui/screens/account.ts', symbol: 'account-del', selector: '#account-del-box' }],
    owners: ['m-profile'],
    capabilities: 'Production five second timer, fast-forwarded 50x during state verification; the confirmed action only emits a fixture event.',
    obligations: ['The same component inside the Profil and Konto tabs is shown by profile-delete-confirm and account-deletion.'],
    expectations: [
      { state: 'link', selector: '#fb-danger.danger:not([hidden])', absent: '#fb-danger-box:not([hidden])' },
      { state: 'box-open', selector: '#fb-danger-box:not([hidden]) #fb-danger-go:disabled', act: () => click('#fb-danger') },
      { state: 'box-open', selector: '#fb-danger-box #fb-danger-cancel', focused: true },
      { state: 'final-ready', selector: '#fb-danger-box:not([hidden]) #fb-danger-go.danger-fill:not(:disabled)', act: async () => { click('#fb-danger-cancel'); await fastConfirm('#fb-danger'); } },
      { state: 'cancelled', selector: '#fb-danger:not([hidden])', absent: '#fb-danger-box:not([hidden])', act: () => click('#fb-danger-cancel') },
    ],
    async mount({ card, emit }) {
      const [{ dangerAsk, setupConfirm }] = await Promise.all([import('../../../src/ui/components/confirm')]);
      const root = specimen(card, 'dangerAsk()');
      const actions = document.createElement('div'); actions.className = 'actions';
      actions.innerHTML = `<span class="left">${dangerAsk('fb-danger', 'screens.profile.delete', 'screens.profile.deleteText', 'screens.profile.deleteGo')}</span>`;
      root.append(actions);
      setupConfirm('fb-danger', 'screens.profile.deleteGo', () => emit({ name: 'confirm.go' }), { box: 'fb-danger-box' });
    },
  },
];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = feedback;
