import { decl } from './chrome.decl';
export { order } from './chrome.decl';
import type { FixtureContext, LibraryCase, Mutable, SourceRef, StateExpectation } from '../types';
import type { GameAwardView } from '../../../src/profile/economy';
import type { Profile, ProfileStats } from '../../../src/config/types';
import type { Tournament } from '../../../src/tournament/model';
import type { UiContext } from '../../../src/ui/context';
import { serviceModel, type ServiceOptions } from '../net-fixture';
import { screenModel, tourPlayers } from '../screen-fixture';
import { settingsFixture } from '../fixtures';
import { mountHomeMenu, PORTS_NOTE as NOTE, showToolbar } from '../case-setup';
import { click, until } from '../acts';
import { specimen } from '../scaffold';
import { t, type TextKey } from '../../../src/i18n';
import { PALETTES } from '../../../src/data/colors';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { DEFAULT_BINDINGS } from '../../../src/config/bindings';
import { createMenuKeyboard } from '../../../src/ui/keyboard-nav';

/**
 * In-match and global chrome: pause, tournament overlay, game over, tilt HUD, rotate hint, menu button, touch controls,
 * control hint, navigation dialog, brand and boot error. Every case mounts the production factory
 * through the same ports as the menu cases; ports emit visible events and never reach a service.
 */
const key = (path: TextKey, params?: Record<string, string | number>) => () => t(path, params);
const src = (file: string, symbol: string, selector?: string): SourceRef => ({ file, symbol, selector });
const U = 'src/ui/screens/', C = 'src/ui/components/';
const menuRoot = (): HTMLElement => document.getElementById('menu')!;
/** The mounted case's context and re-render hook, so a state act can mutate the fixture view and repaint. */
let live: { ctx: UiContext; render(): void } | null = null;
const cur = (): NonNullable<typeof live> => { if (!live) throw new Error('No chrome case is mounted'); return live; };
/** During a match the production menu layer carries `.hidden`; without it #menu would sit over the overlays. */
const hideMenu = (): void => menuRoot().classList.add('hidden');

// ---------------------------------------------------------------- Pause
type Participant = UiContext['query']['matchOverview']['participants'][number];
const human = (name: string, color: string): Participant => ({ name, color, difficulty: null, skin: { id: 'bumps', parts: [] } });
const bot = (difficulty: number): Participant => ({ name: 'Bot', color: '#2ecc71', difficulty, skin: { id: 'bumps', parts: [] } });
interface OverviewPatch { participants: [Participant, Participant]; maxSets?: number; custom?: boolean; speedFactor?: number; mode?: 'bot' | 'bots' | '2p' | 'online' }
type PadLoss = ReturnType<UiContext['padClaim']['lost']>;
/** The pads each side lost (#2573); the next `overview` act clears it, so no state inherits a pad line. */
function setPadLoss(lost: PadLoss): void { const { ctx } = cur(); ctx.padClaim = { ...ctx.padClaim, lost: () => lost }; }
const padLoss = (lost: PadLoss) => (): void => { setPadLoss(lost); cur().render(); };
const padLine = (side: 'left' | 'right', state: 'missing' | 'back' | 'unsure') => () => t(`screens.padLost.${state}`, { side: t(`screens.padClaim.${side}`) });
/** Replaces the whole overview so a state never inherits a field from the previous one. */
const overview = (patch: OverviewPatch) => (): void => {
  const { ctx, render } = cur();
  (ctx.query as Mutable<UiContext['query']>).matchOverview = { participants: patch.participants, maxSets: patch.maxSets ?? 3, speedFactor: patch.speedFactor ?? 1, custom: patch.custom ?? false,
    pointPlayed: true, points: [7, 5], sets: [1, 0], customRules: patch.custom ? { ...CUSTOM_DEFAULT, on: true, speed: patch.speedFactor ?? 1, points: 21, deuce: false, gravity: .7, ball: 1.6, touches: 99 } : null };
  ctx.session.mode = patch.mode ?? 'bot';
  setPadLoss([null, null]);
  render();
};
const phaseAndMode = (pausedFrom: string | null, mode: 'bot' | 'bots' | 'online', linkUp = true): StateExpectation['act'] => () => {
  const { ctx, render } = cur(); (ctx.session as Mutable<UiContext['session']>).pausedFrom = pausedFrom; ctx.session.mode = mode;
  (ctx.query.online as { connectionAlive: boolean }).connectionAlive = linkUp; render();
};
async function mountPauseCase(fixture: FixtureContext, options: ServiceOptions): Promise<void> {
  const [{ mountPause }, svc] = await Promise.all([import('../../../src/ui/screens/pause'), serviceModel(fixture, { paused: true, ...options })]);
  const handle = mountPause(menuRoot(), svc.ctx);
  svc.ctx.router.register(handle.def, handle.el);
  svc.ctx.router.show('m-pause');
  handle.render();
  svc.setRender(() => handle.render());
  live = { ctx: svc.ctx, render: () => handle.render() };
}
const pauseMeta = { group: 'Screens', owners: ['m-pause'], sources: [src(`${U}pause.ts`, 'mountPause / overviewHtml / pauseMainLabel', '#m-pause')] } as const;
const rule = (nth: 1 | 2) => `#p-overview .pause-rules > div:nth-child(${nth}) dd`;

const pauseOverview: LibraryCase = {
  ...pauseMeta, ...decl('pause-overview'), title: 'Pause · match overview',
  description: `The effective match shown while paused: participants (humans, bot difficulty), sets rule (Bo1/Bo3/Bo5/other) and speed (custom or factor). ${NOTE}`,

  obligations: ['The overview is the same markup for online matches; only the participant names come from the online lobby rules.'],
  capabilities: 'Real pause factory; the fixture replaces the MatchOverview and re-renders.',
  expectations: [
    { state: 'bot', selector: '#p-overview .pause-participants .pause-bot', text: key('menu.setup.bot'), act: overview({ participants: [human('Ada', '#ff7a1a'), bot(1)] }) },
    // #1815: the bot line is "Bot · <difficulty>" and nothing more; its personality is never shown.
    { state: 'bot', selector: '#p-overview .pause-participants .pause-bot', text: () => `${t('menu.setup.bot')} · ${t('menu.diff.1')}` },
    { state: '2p', selector: '#p-overview .pause-participants', text: 'Bo', absent: '.pause-bot', act: overview({ participants: [human('Ada', '#ff7a1a'), human('Bo', '#2f8cff')], mode: '2p' }) },
    { state: 'bots', selector: '#p-overview .pause-participants > :nth-child(3) .pause-bot', act: overview({ participants: [bot(0), bot(2)], mode: 'bots' }) },
    { state: 'online', selector: '#p-overview .pause-participants', text: 'Ada', absent: '.pause-bot', act: overview({ participants: [human('Ada', '#ff7a1a'), human('Bo', '#2f8cff')], mode: 'online' }) },
    { state: 'untrusted-color', selector: '#p-overview .pause-participant:first-child strong[style="--participant-color:#ff7a1a"]', absent: '#p-overview [style*="display"]', act: overview({ participants: [human('Ada', '#ff7a1a;display:none'), human('Bo', '#2f8cff')], mode: 'online' }) },
    { state: 'custom-rules', selector: '#p-overview .pause-rules > div:nth-child(3) dt', text: key('menu.setup.points'), also: '#p-overview .inline-icon svg[aria-hidden="true"]', act: overview({ participants: [human('Ada', '#ff7a1a'), bot(1)], custom: true, speedFactor: 1.5 }) },
    { state: 'bo1', selector: rule(1), text: key('menu.setup.oneSet'), act: overview({ participants: [human('Ada', '#ff7a1a'), bot(1)], maxSets: 1 }) },
    { state: 'bo3', selector: rule(1), text: key('menu.setup.bo3'), act: overview({ participants: [human('Ada', '#ff7a1a'), bot(1)], maxSets: 3 }) },
    { state: 'bo5', selector: rule(1), text: key('menu.setup.bo5'), act: overview({ participants: [human('Ada', '#ff7a1a'), bot(1)], maxSets: 5 }) },
    { state: 'pad-missing', selector: '#p-pads [data-state=missing]', text: padLine('right', 'missing'), act: padLoss([null, 'missing']) },
    { state: 'pad-back', selector: '#p-pads [data-state=back]', text: padLine('right', 'back'), act: padLoss([null, 'back']) },
    { state: 'pad-unsure', selector: '#p-pads [data-state=unsure]', text: padLine('left', 'unsure'), act: padLoss(['unsure', null]) },
    { state: 'pad-both-lost', selector: '#p-pads span:nth-child(2)', text: padLine('right', 'missing'), also: '#p-pads span:nth-child(1)', act: padLoss(['missing', 'missing']) },
    { state: 'pad-none', selector: '#p-pads[hidden]', absent: '#p-pads span', act: padLoss([null, null]) },
    { state: 'other-sets', selector: rule(1), text: key('online.rule.bestOf', { n: 7 }), act: overview({ participants: [human('Ada', '#ff7a1a'), bot(1)], maxSets: 7 }) },
  ],
  mount: fixture => mountPauseCase(fixture, {}),
};
const pauseActions: LibraryCase = {
  ...pauseMeta, ...decl('pause-actions'), title: 'Pause · resume, settings and leave labels',
  description: `The pause board (#1204, #3259): the X resumes like Escape; Continue comes first, then Settings, Stats and Quests as icon buttons and the quiet leave link. The link is labelled by what the player is doing: give up a running match, leave a finished one, end a bot-vs-bot watch. ${NOTE}`,
   obligations: [],
  capabilities: 'Real pause factory; clicks emit match.resume, settings.open, own.show and match.toMainMenu.',
  expectations: [
    { state: 'give-up', selector: '.pause-actions > #p-main.pause-quiet', text: key('menu.pause.giveUp') },
    { state: 'leave', selector: '#p-main', text: key('menu.pause.leave'), act: phaseAndMode('over', 'bot') },
    { state: 'end-game', selector: '#p-main', text: key('menu.pause.endGame'), act: phaseAndMode(null, 'bots') },
    { state: 'resume', selector: '.pause-actions > #p-resume.primary', role: 'button', text: key('menu.pause.resume') },
    { state: 'close', selector: '#m-pause .board > #p-close.pclose', role: 'button', text: key('menu.pause.resume') },
    { state: 'settings', selector: '#p-settings', role: 'button', text: key('menu.pause.settings') },
    { state: 'stats', selector: '#p-stats', role: 'button', text: key('menu.pause.stats') },
  ],
  mount: fixture => mountPauseCase(fixture, {}),
};
/** Opens the confirmation of a bot match: presses Give up on the pause board. */
const askSure = (): void => { cur().ctx.session.mode = 'bot'; document.getElementById('p-main')!.click(); };
const pauseGiveUp: LibraryCase = {
  ...pauseMeta, ...decl('pause-give-up'), title: 'Pause · give up (bot, career, weekly event)',
  sources: [...pauseMeta.sources, src('src/ui/components/give-up-confirm.ts', 'giveUpConfirmHtml / bindGiveUpConfirm', '#p-sure')],
  description: `Give up in a match against a bot asks once (#2734), with the confirmation of the match-in-progress card: the warning, Cancel and Give up. Cancel and the X (Escape, pad B) return to the list with the focus on Give up. ${NOTE}`,
  obligations: ['Online and local two-player matches give up at once; the unit tests of the pause cover them.'],
  capabilities: 'Real pause factory; each state presses Give up in a bot match; the second Give up emits match.giveUp.',
  expectations: [
    { state: 'confirm', selector: '#p-sure:not([hidden]) [data-om-sure-text]', text: key('screens.menu.openMatchSure'), absent: '#p-list:not([hidden]), #p-main:not([hidden])', act: askSure },
    { state: 'confirm', selector: '#p-sure [data-om-yes].danger-fill', role: 'button', text: key('menu.pause.giveUp') },
    { state: 'confirm', selector: '#p-sure [data-om-cancel]:focus', role: 'button', text: key('screens.common.cancel') },
    { state: 'cancelled', selector: '.pause-actions > #p-main:focus', absent: '#p-sure:not([hidden])', act: () => { askSure(); document.querySelector<HTMLElement>('#p-sure [data-om-cancel]')!.click(); } },
    { state: 'closed-x', selector: '.pause-actions > #p-main:focus', absent: '#p-sure:not([hidden])', act: () => { askSure(); document.getElementById('p-close')!.click(); } },
  ],
  mount: fixture => mountPauseCase(fixture, {}),
};
/** Opens the tournament's question: presses Give up on the pause board. */
const askWho = (): void => { cur().ctx.session.mode = 'tournament'; document.getElementById('p-main')!.click(); };
const pauseWho: LibraryCase = {
  ...pauseMeta, ...decl('pause-who'), title: 'Pause · who gives up (tournament)',
  description: `In a tournament Give up asks first which of the two players gives up (#2410): one button per player name and a way back to the pause. The named player loses the match; the choice is a group named by its question. ${NOTE}`,
  obligations: ['The settlement of the named give-up is covered by the session and profile unit tests.'],
  capabilities: 'Real pause factory; each state sets the tournament mode before it presses Give up; a name button emits match.giveUp with its seat.',
  expectations: [
    { state: 'question', selector: '#p-who:not([hidden])[role="group"] #p-who-title', text: key('menu.pause.whoGivesUp'), absent: '#p-list:not([hidden]), #p-main:not([hidden])', act: askWho },
    { state: 'names', selector: '#p-who:not([hidden]) #p-who-0.btn', role: 'button', text: 'Ada', also: '#p-who-1', act: askWho },
    { state: 'back', selector: '#p-who:not([hidden]) #p-who-back', role: 'button', text: key('screens.common.back'), act: askWho },
    { state: 'closed', selector: '#p-list:not([hidden]) #p-settings', absent: '#p-who:not([hidden])', act: () => { askWho(); document.getElementById('p-who-back')!.click(); } },
  ],
  mount: fixture => mountPauseCase(fixture, {}),
};
const pauseOnline: LibraryCase = {
  ...pauseMeta, ...decl('pause-online'), title: 'Pause · online match',
  description: `Giving up a running online match emits online.giveUp: both players get the online end screen and the link stays for a rematch (#2412). Over the result, or while the link is down, the button reads Leave and emits online.leave, then returns to the menu. ${NOTE}`,
   obligations: ['The transport that carries the giveUp and leave messages is covered by the net tests.'],
  capabilities: 'Real pause factory with the online action port captured as events.',
  expectations: [
    { state: 'online-leave', selector: '#p-main', text: key('menu.pause.leave'), act: phaseAndMode('over', 'online') },
    { state: 'online-give-up', selector: '#p-main', text: key('menu.pause.giveUp'), act: phaseAndMode(null, 'online') },
    // The link is down (reconnecting): a give-up message would be lost, so the button leaves like it does over the result.
    { state: 'online-link-down', selector: '#p-main', text: key('menu.pause.leave'), act: phaseAndMode(null, 'online', false) },
  ],
  mount: fixture => mountPauseCase(fixture, { mode: 'online', sessionMode: 'online' }),
};

// ---------------------------------------------------------------- Tournament overlay
interface TourSpec { format?: 'single' | 'double'; names: readonly string[]; played: number; shared?: boolean; ask?: boolean }
/** Starts the run of the seated players and plays its first `played` matches. */
async function playRun(tour: Tournament, played: number): Promise<void> {
  const [{ startRun, nextMatch, recordResult }, { seededRng }] = await Promise.all([import('../../../src/tournament/run'), import('../../../src/sim/rng')]);
  startRun(tour, seededRng(490));
  // Real run lifecycle: each recorded result updates stats, lastResult and the bracket exactly as a played match does.
  for (let i = 0; i < played; i++) {
    if (!nextMatch(tour)) break;
    const bo3 = i % 2 === 1;
    // `points` counts all sets: a best-of-three also played 15:11 and 12:15 before the last set in `score`.
    recordResult(tour, { winIdx: (i % 2) as 0 | 1, score: [15, 9 + i], points: bo3 ? [15 + 12 + 15, 11 + 15 + 9 + i] : [15, 9 + i], sets: bo3 ? [2, 1] : [1, 0], setsMode: bo3 ? 3 : 1, stats: { longest: 6, rally: 4, smashes: [2, 1], faults: [1, 3], touches: [22, 19] } });
  }
  tour.cur = null;
}
async function mountTourCase(fixture: FixtureContext, spec: TourSpec): Promise<void> {
  const [{ mountTournamentOverlay }, model] = await Promise.all([
    import('../../../src/ui/screens/tournament-overlay'),
    screenModel(fixture, { profile: true }),
  ]);
  const { ctx } = model;
  const tour = ctx.session.tour;
  tour.format = spec.format ?? 'single';
  tour.players = tourPlayers(spec.names, 'p-ada');
  if (!spec.shared) tour.players.forEach((p, i) => { p.device = i % 2 ? 'arrows' : 'wasd'; });
  tour.stage = 'running';
  await playRun(tour, spec.played);
  hideMenu();
  const overlay = mountTournamentOverlay(ctx);
  ctx.router.register(overlay.def, overlay.host);
  overlay.show();
  if (spec.ask) document.getElementById('t-abort')!.click();
  const keyboard = createMenuKeyboard(document.getElementById('menu')!, ctx.router);
  overlay.el.addEventListener('fixture-pad-down', () => keyboard.menuAction('down'));
  overlay.el.addEventListener('pointerdown', () => keyboard.noteInput('pointer'));
  live = { ctx, render: () => overlay.render() };
}
const tourMeta = { group: 'Screens', owners: ['tour'], sources: [src(`${U}tournament-overlay.ts`, 'mountTournamentOverlay / renderTournament', '#tour')] } as const;
const FOUR = ['Ada', 'Bo', 'Cy', 'Di'];
const tourRunning: LibraryCase = {
  ...tourMeta, ...decl('tournament-running'), title: 'Tournament overlay · running bracket',
  description: `A four-player single-elimination bracket after the first semi-final, built by the real bracket and run modules: a finished match with winner and loser, the next match with the device chips, a pending final slot, the last result and the eliminated list. A Custom run (#1667) shows its rule line under the subtitle; a Standard run shows none. ${NOTE}`,

  obligations: ['The play loop that records each real result is covered by the tournament unit tests; the overlay is shown with a recorded bracket.'],
  capabilities: 'Real overlay and tournament modules with a seeded bracket; Start emits match.newGame, Abort emits tournament.leave.',
  expectations: [
    { state: 'title', selector: '#tour .board > .ptitle > h1', text: key('menu.tsetup.title') },
    { state: 'title', selector: '#t-sub.hint' },
    { state: 'pending', selector: '#t-bracket .match .p.tbd' },
    { state: 'next', selector: '#t-bracket .match.next' },
    { state: 'done', selector: '#t-bracket .match.done .match-score' },
    { state: 'winner-loser', selector: '#t-bracket .match.done .p.win' },
    { state: 'winner-loser', selector: '#t-bracket .match.done .p.lose' },
    { state: 'last-result', selector: '#t-next > .tnote:nth-child(1)' },
    { state: 'eliminated', selector: '#t-next > .tnote:nth-child(2)' },
    { state: 'abort', selector: '#tour .board-foot-start > #t-abort', role: 'button', text: key('menu.tour.abort') },
    { state: 'start', selector: '#tour .board-foot > #t-go:not(:disabled)', role: 'button', text: key('menu.tour.startGame') },
    { state: 'pad-focus', selector: '#t-go', focused: true, act: () => { document.getElementById('tour')!.dispatchEvent(new Event('fixture-pad-down')); } },
    { state: 'standard-rules', selector: '#t-sub.hint', absent: '#t-rule-pills:not([hidden])' },
    { state: 'custom-rules', selector: '#t-rule-pills:not([hidden]) .pill:nth-child(5).changed', text: () => t('menu.setup.ruleValue', { row: t('menu.setup.gravity'), value: t('menu.setup.gravity.moon') }),
      act: () => { const s = live!.ctx.session; Object.assign(s.tour.rules, { on: true, points: 21, gravity: 0.7 }); live!.render(); } },
  ],
  mount: fixture => mountTourCase(fixture, { names: FOUR, played: 1 }),
};
const tourConflict: LibraryCase = {
  ...tourMeta, ...decl('tournament-conflict'), title: 'Tournament overlay · input conflict',
  description: `Both sides of the next match use the mouse: the polite status names the conflict and Start stays disabled until a side changes its input. ${NOTE}`,
   obligations: [],
  capabilities: 'Real overlay; the conflict comes from the real input-conflict rules over the fixture device capabilities.',
  expectations: [
    { state: 'input-conflict', selector: '#t-input-conflict[role="status"]', text: key('screens.input.conflict.shared') },
    { state: 'start-disabled', selector: '#t-go:disabled' },
  ],
  mount: fixture => mountTourCase(fixture, { names: FOUR, played: 0, shared: true }),
};
const tourFinished: LibraryCase = {
  ...tourMeta, ...decl('tournament-finished'), title: 'Tournament overlay · finished with podium and stats',
  description: `A completed run: title, podium, the stats table and the rematch / back-to-menu buttons. Rematch rebuilds the bracket through the real run module. ${NOTE}`,
   obligations: [],
  capabilities: 'Real overlay with a fully recorded bracket.',
  expectations: [
    { state: 'finished', selector: '#tour .board > .ptitle > h1', text: key('menu.tour.done') },
    { state: 'podium', selector: '#t-podium .podium .pod.p1 .place' },
    { state: 'stats-box', selector: '#t-statsbox table.stats tr' },
    { state: 'again', selector: '#tour .board-foot > #t-go:not(:disabled)', text: key('menu.tour.again') },
    { state: 'to-menu', selector: '#tour .board-foot-start > #t-abort', text: key('menu.tour.toMenu') },
  ],
  mount: fixture => mountTourCase(fixture, { names: FOUR, played: 99 }),
};
/** Names of 20 characters, the longest the setup takes. */
const LONG_NAMES = ['Maximiliane-Sophie V', 'Bartholomäus Krügers', 'Wilhelmina Sanderson', 'Konstantin Albrechts'];
const OUTFITS = [['cowboyhat', 'handlebar', 'cowboyvest'], ['tophat', 'bowtie', 'blacksuit'], ['crown'], ['cowboyhat']];
/** A played-out run whose players all have a profile with an outfit (#2817). */
const podiumOf = (names: readonly string[], purist = false) => async (): Promise<void> => {
  const { ctx, render } = live!, { tour } = ctx.session;
  ctx.session.purist = purist;
  tour.players = tourPlayers(names).map((p, i) => ({ ...p, profileId: `podium-${i}`, device: i % 2 ? 'arrows' : 'wasd' }));
  (ctx.query as Mutable<UiContext['query']>).profileById = id => {
    const parts = OUTFITS[Number(id?.replace('podium-', ''))];
    return parts ? { skin: { id: 'bumps', parts } } as unknown as Profile : null;
  };
  await playRun(tour, 99);
  render();
  // The figures are drawn once their size is known, a frame after the render.
  await until('.podium:not(:has(.pod-figure:not([data-ready])))');
};
const tourPodium: LibraryCase = {
  ...tourMeta, ...decl('tournament-podium'), title: 'Tournament overlay · wobbles on the podium',
  description: `The placed players stand on gold, silver and bronze steps in the colour and outfit of their matches (#2817): the winner in the middle, highest, largest and cheering. Two steps when nobody came third. Names have 20 characters. ${NOTE}`,
  sources: [...tourMeta.sources, src(`${C}podium.ts`, 'createPodium', '.podium'), { file: 'src/render/skins/item-image.ts', symbol: 'drawResultWobble' }],
  obligations: ['The winner hops three times by a CSS animation; with reduced motion every figure stands still.'],
  capabilities: 'Real overlay and tournament modules, and the wobble renderer of the game.',
  expectations: [
    { state: 'three-places', selector: '#t-podium .pod.p3 .pod-figure[data-ready]', act: podiumOf(LONG_NAMES) },
    { state: 'two-places', selector: '#t-podium .pod.p2 .pod-figure[data-ready]', absent: '#t-podium .pod.p3', act: podiumOf(LONG_NAMES.slice(0, 2)) },
    { state: 'unbroken-names', selector: '#t-podium .pod.p3 .pod-name', act: podiumOf(['W', 'M', 'Q', 'O'].map(letter => letter.repeat(20))) },
    { state: 'purist', selector: '#t-podium .pod.p3 .pod-figure[data-ready]', act: podiumOf(LONG_NAMES, true) },
  ],
  async mount(fixture) { await mountTourCase(fixture, { names: FOUR, played: 0 }); await podiumOf(LONG_NAMES)(); },
};
const tourAbortConfirm: LibraryCase = {
  ...tourMeta, ...decl('tournament-abort-confirm'), title: 'Tournament overlay · abort asks first',
  description: `Abbrechen in a running tournament asks first (#1203 choice 6): the footer shows the question, Zurück and the red Turnier beenden, which turns active after a 5 s countdown; Spiel starten is gone until the question closes. A finished tournament leaves at once (tournament-finished). ${NOTE}`,
   obligations: ['The countdown timing is covered by tests/unit/ui/tournament-overlay-mount.test.ts with fake timers.'],
  capabilities: 'Real overlay and the real confirm component; Turnier beenden emits tournament.leave after the countdown.',
  expectations: [
    { state: 'ask', selector: '#tour .board-foot-start > #t-abort-box:not([hidden]) > #t-abort-text[role="alert"]', text: key('menu.tour.abortAsk') },
    { state: 'countdown', selector: '#t-abort-go.danger-fill:disabled', role: 'button', text: key('menu.tour.abortGo') },
    { state: 'back', selector: '#t-abort-cancel', role: 'button', text: key('screens.common.back'), focused: true },
    { state: 'start-hidden', selector: '#t-abort-box:not([hidden])', absent: '#t-go:not([hidden])' },
  ],
  mount: fixture => mountTourCase(fixture, { names: FOUR, played: 1, ask: true }),
};
const tourDouble: LibraryCase = {
  ...tourMeta, ...decl('tournament-double'), title: 'Tournament overlay · double elimination',
  description: `The double-elimination layout: winners and losers brackets and the grand final / decider rounds. A line leads from each match to the one its winner enters, in the winner's colour once it is played, and an open place names the match that fills it (#2816). ${NOTE}`,
   obligations: [],
  capabilities: 'Real overlay and bracket for the double format.',
  expectations: [
    { state: 'losers-bracket', selector: '#t-bracket', text: key('menu.tour.losersBracket') },
    { state: 'grand-final', selector: '#t-bracket', text: key('menu.tour.grandFinal') },
    { state: 'winner-line', selector: '#t-bracket .link.done svg' },
    { state: 'open-line', selector: '#t-bracket .link:not(.done) svg' },
    { state: 'open-places', selector: '#t-bracket .match .p.tbd', text: key('menu.tour.winnerOf', { n: 4 }) },
  ],
  mount: fixture => mountTourCase(fixture, { format: 'double', names: FOUR, played: 2 }),
};

// ---------------------------------------------------------------- Tilt HUD
const tiltHud: LibraryCase = {
  ...decl('tilt-hud'), presentation: 'atom', title: 'Tilt HUD · sensor permission prompt', group: 'Screens',
  description: 'The in-match prompt that asks for the iOS motion-sensor permission. It is shown only while a side is steered by tilt and the permission is still pending. The click emits tilt.request.',
  sources: [src(`${U}tilt-hud.ts`, 'mountTiltHud', '#tilthud / #tiltperm')], owners: ['tilthud'],
   obligations: ['The real sensor permission dialog is a browser feature and is not exercised.'],
  capabilities: 'Real HUD factory; update(show, needsPermission) is driven directly.',
  expectations: [
    { state: 'permission-visible', selector: '#tilthud:not([hidden]) #tiltperm:not([hidden])', role: 'button', text: key('menu.tilt.enable') },
    { state: 'hidden', selector: '#tilthud[hidden]', act: () => hud?.update(false, false) },
    { state: 'granted-hidden', selector: '#tiltperm[hidden]', act: () => hud?.update(true, false) },
  ],
  async mount(fixture) {
    const { mountTiltHud } = await import('../../../src/ui/screens/tilt-hud');
    hideMenu();
    hud = mountTiltHud(() => fixture.emit({ name: 'tilt.request' }));
    hud.update(true, true);
  },
};
let hud: import('../../../src/ui/screens/tilt-hud').TiltHudHandle | null = null;

// ---------------------------------------------------------------- Rotate hint
const rotateHint: LibraryCase = {
  ...decl('rotate-hint'), presentation: 'atom', title: 'Rotate hint · portrait phone match', group: 'Screens',
  description: 'The short line that suggests turning the phone sideways in a portrait phone match (#2164). It sits below the court and above the fixed touch controls; only its close X takes pointer events. Once closed (or once the player rotates while it shows) it stays away for the page session.',
  sources: [src(`${C}rotate-hint.ts`, 'mountRotateHint', '#rotate-hint / #rotate-hint-close')], owners: ['rotate-hint'],
  obligations: ['Orientation and the phone size class come from the frame loop; here update(inMatch, portraitPhone) is driven directly.'],
  capabilities: 'Real hint factory; the close X runs its production handler.',
  expectations: [
    { state: 'shown', selector: '#rotate-hint:not([hidden])[role="status"]', text: key('menu.rotateHint') },
    { state: 'hidden', selector: '#rotate-hint[hidden]', act: () => rotate?.update(false, true) },
    { state: 'closed', selector: '#rotate-hint[hidden]', act: () => { rotate?.update(true, true); click('#rotate-hint-close'); } },
  ],
  async mount() {
    const { mountRotateHint } = await import('../../../src/ui/components/rotate-hint');
    hideMenu();
    rotate = mountRotateHint(document.body);
    rotate.update(true, true);
  },
};
let rotate: import('../../../src/ui/components/rotate-hint').RotateHintHandle | null = null;

// ---------------------------------------------------------------- Game over
/**
 * A real GameAwardView from settleGame(), like the profile service: awardFor() prices a full bot game (level 1) and settle adds
 * the streak and the gold factor. A won game ends on win `streak` (default 1, a first win). The profile has its first-win gold,
 * level gold and milestone items paid already, so a state that shows them adds them itself.
 */
export async function awardView(name: string, xpBefore: number, won: boolean, streak = 1): Promise<GameAwardView> {
  const [{ awardFor, milestoneItemsUpTo }, { matchPoints, settleGame }, { newProfileStats }] = await Promise.all([
    import('../../../src/profile/economy'), import('../../../src/profile/settle'), import('../../../src/profile/model'),
  ]);
  const winner: 0 | 1 = won ? 0 : 1, sets: [number, number] = won ? [2, 1] : [1, 2], setScores = [[15, 9], [11, 15], [15, 12]] as const, smashes: [number, number] = [3, 1];
  const base = awardFor({ winner, side: 0, sets, setScores, smashes, target: 15, pointsToWin: 15, mode: 'bot', botLevel: 1 });
  const st: ProfileStats = { ...newProfileStats(), xp: xpBefore, rewardStreak: won ? streak - 1 : 0, rewardLevel: Number.MAX_SAFE_INTEGER, firstWinGold: true };
  const result = {
    winner, score: [15, 12] as [number, number], points: matchPoints({ score: [15, 12], setScores }), sets, stats: { longest: 4, rally: 4, smashes, faults: [0, 1] as [number, number], touches: [40, 38] as [number, number] },
    maxDeficit: [4, 4] as [number, number], playSeconds: 300, level: 1, mode: 'bot' as const, turbo: false, setsMode: 3,
  };
  const { view } = settleGame(st, { kind: 'game', name, side: 0, result, base, full: true }, { hour: 12, inventory: milestoneItemsUpTo(Number.MAX_SAFE_INTEGER) });
  if (!view) throw new Error('settleGame paid no award for a played game');
  return view;
}
interface GameOverSpec { mode?: 'bot' | '2p' | 'tournament' | 'bots' | 'online'; phase?: string; awards?: readonly (GameAwardView | null)[]; purist?: boolean; score?: UiContext['query']['matchScore']; maxSets?: number; participants?: [Participant, Participant] }
/** Ada beat Bo 2:1 (the fixture's participants), as in the mockup's example (section C); a state may pass another score. */
const PLAYED = { givenUp: false, giver: null } as const;
const WON_21: UiContext['query']['matchScore'] = { sets: [2, 1], setScores: [[15, 12], [9, 15], [15, 13]], stats: { longest: 4, smashes: [3, 1], faults: [0, 1] }, result: { ...PLAYED, winner: 0 } };
/** A match given up (#2410): Ada leads 1:0 with 15:11, the second set stood at 6:9; `giver` is the side that gave up. */
const givenUp = (giver: 0 | 1 | null, setScores: [number, number][] = [[15, 11], [6, 9]]): UiContext['query']['matchScore'] => ({ sets: [1, 0], setScores, stats: { longest: 4, smashes: [4, 2], faults: [0, 1] }, result: { givenUp: true, giver, winner: giver === null ? null : giver === 0 ? 1 : 0 } });
const setGameOver = (spec: GameOverSpec) => (): void => {
  const { ctx, render } = cur();
  ctx.session.mode = spec.mode ?? 'bot';
  (ctx.query as Mutable<UiContext['query']>).phase = spec.phase ?? 'over';
  (ctx.query as Mutable<UiContext['query']>).matchScore = spec.score ?? WON_21;
  (ctx.query as Mutable<UiContext['query']>).matchOverview = { ...ctx.query.matchOverview, maxSets: spec.maxSets ?? 3, ...(spec.participants && { participants: spec.participants }) };
  ctx.session.purist = !!spec.purist;
  if (spec.awards) (ctx.session as Mutable<UiContext['session']>).lastAwards = [spec.awards[0] ?? null, spec.awards[1] ?? null];
  render();
};
async function mountGameOverCase(fixture: FixtureContext, spec: GameOverSpec): Promise<void> {
  const [{ mountGameOver }, model] = await Promise.all([import('../../../src/ui/screens/game-over'), screenModel(fixture, { profile: true })]);
  hideMenu();
  const handle = mountGameOver(model.ctx);
  live = { ctx: model.ctx, render: () => handle.render() };
  // The game renders per frame; here the board follows the window by its resize event (figure size, #2809).
  window.addEventListener('resize', live.render);
  window.__gameOverFixture = { set: (mode, phase) => setGameOver({ mode, phase })() };
  setGameOver(spec)();
}
declare global { interface Window { __gameOverFixture?: { set(mode: UiContext['session']['mode'], phase: string): void } } }
const openGameOver = (keyboard: boolean): void => {
  setGameOver({ phase: 'play' })();
  document.dispatchEvent(keyboard ? new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }) : new PointerEvent('pointerdown', { bubbles: true }));
  setGameOver({})();
};
const overMeta = { group: 'Screens', owners: ['gameover'], sources: [src(`${U}game-over.ts`, 'mountGameOver / gameOverButtons / gameOverVisible', '#gameover'), src(`${C}award-presenter.ts`, 'createAwardPresenter / cardHtml', '.award')] } as const;
const gameOverButtons: LibraryCase = {
  ...overMeta, ...decl('game-over-buttons'), title: 'Game over · result board and buttons per mode',
  description: `The result board on the game overlay host (#1204, #3259): no X, the winner in the ribbon, both wobbles on the beach, the set score, the rewards, the folded match facts, and in the footer Exit as an icon left of Neue Runde for bot and local 2p, only "to the plan" for a tournament. No board for bot-vs-bot, online (online-end owns it) or while the game still runs. ${NOTE}`,

  obligations: ['The award cards over these buttons are shown by game-over-awards.'], capabilities: 'Real overlay factory; clicks emit round.new, match.exitToMenu and tournament.show.',
  expectations: [
    { state: 'bot', selector: '#gameover:not([hidden]) #go-new', role: 'button', text: key('screens.go.new'), act: setGameOver({ mode: 'bot' }) },
    { state: 'bot', selector: '#gameover .board-foot > #go-new:first-child', absent: '#gameover .board-foot > .left:first-child' },
    { state: 'bot', selector: '#gameover .board-foot > .left > #go-exit', text: key('screens.go.exit'), absent: '#gameover .pclose' },
    { state: 'bot', selector: '#gameover-title', text: key('screens.go.winner', { name: 'Ada' }) },
    { state: 'bot', selector: '#gameover .go-score small', text: key('screens.go.setResults', { list: '15:12 · 9:15 · 15:13' }) },
    { state: 'bot', selector: '#gameover .go-facts-toggle[aria-expanded="false"]', role: 'button', text: key('screens.go.facts'), absent: '#gameover .go-stats:not([hidden])' },
    { state: 'facts-open', selector: '#gameover .go-stats span:first-child', text: key('hud.stats.longest', { n: 4 }), act: () => { setGameOver({ mode: 'bot' })(); document.querySelector<HTMLElement>('#gameover .go-facts-toggle[aria-expanded="false"]')?.click(); } },
    { state: 'loser-wins', selector: '#gameover-title', text: key('screens.go.winner', { name: 'Bo' }), act: setGameOver({ mode: 'bot', score: { sets: [0, 1], setScores: [[11, 15]], stats: { longest: 7, smashes: [0, 2], faults: [1, 0] }, result: { ...PLAYED, winner: 1 } } }) },
    { state: 'loser-wins', selector: '#gameover .go-sets', text: '0 : 1' },
    // #2162 AC-1: a one-set match shows its points as the large score, no set line.
    { state: 'one-set', selector: '#gameover .go-sets', text: '1 : 10', absent: '#gameover .go-score small', act: setGameOver({ mode: 'bot', maxSets: 1, score: { sets: [0, 1], setScores: [[1, 10]], stats: { longest: 3, smashes: [0, 1], faults: [1, 0] }, result: { ...PLAYED, winner: 1 } } }) },
    // #2410: a give-up ends with the score as it stands; the ribbon names no winner for the one who gave up, the buttons are the same.
    { state: 'given-up-bot', selector: '#gameover-title', text: key('screens.go.givenUp'), absent: '#gameover .go-note:not([hidden])', act: setGameOver({ mode: 'bot', score: givenUp(0) }) },
    { state: 'given-up-bot', selector: '#gameover .go-score small', text: key('screens.go.setResults', { list: '15:11 · 6:9' }) },
    { state: 'given-up-bot', selector: '#gameover .board-foot > #go-new.primary' },
    { state: 'given-up-2p', selector: '#gameover-title', text: key('screens.go.endedEarly'), absent: '#gameover .go-note:not([hidden])', act: setGameOver({ mode: '2p', score: givenUp(null) }) },
    { state: 'given-up-2p', selector: '#gameover .board-foot > .left > #go-exit', text: key('screens.go.exit') },
    { state: 'given-up-tournament', selector: '#gameover-title', text: key('screens.go.winner', { name: 'Ada' }), act: setGameOver({ mode: 'tournament', score: givenUp(1) }) },
    { state: 'given-up-tournament', selector: '#gameover .go-note:not([hidden])', text: key('screens.go.gaveUp', { name: 'Bo' }) },
    { state: 'given-up-tournament', selector: '#gameover .board-foot > #go-plan.primary', absent: '#go-new' },
    { state: '2p', selector: '#gameover:not([hidden]) #go-new', act: setGameOver({ mode: '2p' }) },
    { state: 'tournament', selector: '#gameover .board-foot > #go-plan.primary', text: key('screens.go.plan'), absent: '#go-new', act: setGameOver({ mode: 'tournament' }) },
    { state: 'keyboard-open', selector: '#go-new', focused: true, act: () => openGameOver(true) },
    { state: 'pointer-open', selector: '#gameover:not([hidden]) #go-new:not(:focus)', act: () => openGameOver(false) },
    { state: 'hidden-bots', selector: '#gameover[hidden]', act: setGameOver({ mode: 'bots' }) },
    { state: 'hidden-online', selector: '#gameover[hidden]', act: setGameOver({ mode: 'online' }) },
    { state: 'hidden-running', selector: '#gameover[hidden]', act: setGameOver({ mode: 'bot', phase: 'play' }) },
  ],
  mount: fixture => mountGameOverCase(fixture, {}),
};
const gameOverAwards: LibraryCase = {
  ...overMeta, ...decl('game-over-awards'), title: 'Game over · award cards',
  description: `XP and gold cards from real settleGame() results, each a light card on the result board's sand with the side's name and colour: one or two sides (side by side from 640px), a win streak, a level-up (old and new level), progression hidden (Purist) and no profile. ${NOTE}`,

  obligations: ['The animated bar fill is a Web Animations timeline; the catalog asserts its end state, not the motion.'], capabilities: 'Real award presenter over the Game over overlay.',
  expectations: [
    { state: 'one-award', selector: '#gameover.hasawards:not(.twoawards) .board .award .xpbar', act: async () => setGameOver({ awards: [await awardView('Ada', 100, true)] })() },
    { state: 'two-awards', selector: '#gameover.twoawards .award:nth-child(2) .who', act: async () => setGameOver({ awards: [await awardView('Ada', 100, true), await awardView('Bo', 100, false)] })() },
    { state: 'streak', selector: '.award .awline.streak svg[aria-hidden="true"]', act: async () => setGameOver({ awards: [await awardView('Ada', 100, true, 3), await awardView('Bo', 100, false)] })() },
    { state: 'level-up', selector: '.award .lvnum .old', act: async () => {
      const { thresholdFor } = await import('../../../src/profile/economy');
      setGameOver({ awards: [await awardView('Ada', thresholdFor(3) - 5, true), null] })();
    } },
    { state: 'level-gold', selector: '.award .awline.levelgold', act: async () => {
      const { thresholdFor, levelRewards } = await import('../../../src/profile/economy');
      const view = await awardView('Ada', thresholdFor(3) - 5, true);
      setGameOver({ awards: [{ ...view, levelGold: levelRewards(2, 3).gold }, null] })();
    } },
    { state: 'milestone', selector: '.award .awline.levelitem', act: async () => {
      const { thresholdFor, levelRewards } = await import('../../../src/profile/economy');
      const view = await awardView('Ada', thresholdFor(15) - 5, true), r = levelRewards(14, 15);
      setGameOver({ awards: [{ ...view, levelGold: r.gold, levelItems: r.items }, null] })();
    } },
    { state: 'first-win', selector: '.award .awline.firstwingold', text: key('screens.go.firstWinGold', { n: 100 }), act: async () => {
      setGameOver({ awards: [{ ...await awardView('Ada', 100, true), firstWinGold: 100 }, null] })();
    } },
    // #2647: a notice on the board opens its own row under the score; the board reads the toast stack on its next render.
    { state: 'notice', selector: '#gameover .go-notice:not([hidden])', act: async () => {
      setGameOver({ awards: [{ ...await awardView('Ada', 100, true), firstWinGold: 100 }, null] })();
      const { toast } = await import('../../../src/ui/components/toast');
      toast(t('screens.go.firstWinGold', { n: 100 }));
      cur().render();
    } },
    { state: 'progression-off', selector: '#gameover:not([hidden])', absent: '.award', act: async () => setGameOver({ awards: [await awardView('Ada', 100, true), null], purist: true })() },
    { state: 'no-awards', selector: '#gameover:not(.hasawards)', act: setGameOver({ awards: [null, null] }) },
  ],
  async mount(fixture) {
    await mountGameOverCase(fixture, {});
    setGameOver({ awards: [await awardView('Ada', 100, true, 3), await awardView('Bo', 100, false)] })();
  },
};

/** #2809: both players in full outfits; long names widen the ribbon and the award cards. */
const dressed = (names: [string, string] = ['Ada', 'Bo']): [Participant, Participant] => [
  { name: names[0], color: PALETTES.Orange.base, difficulty: null, skin: { id: 'bumps', parts: ['cowboyhat', 'handlebar', 'cowboyvest'] } },
  { name: names[1], color: PALETTES.Blau.base, difficulty: 1, skin: { id: 'bumps', parts: ['tophat', 'bowtie', 'blacksuit'] } },
];
const PLAIN: [Participant, Participant] = [human('Ada', PALETTES.Orange.base), human('Bo', PALETTES.Blau.base)];
/** A one-set match by its points; the side with more points won. */
const oneSet = (a: number, b: number): UiContext['query']['matchScore'] => ({ sets: a > b ? [1, 0] : [0, 1], setScores: [[a, b]], stats: { longest: 7, smashes: [3, 1], faults: [0, 1] }, result: { ...PLAYED, winner: a > b ? 0 : 1 } });
const figures = (spec: GameOverSpec & { won: boolean; two?: boolean }) => async (): Promise<void> => {
  const names = (spec.participants ?? dressed()).map(p => p.name);
  setGameOver({ maxSets: 1, participants: dressed(), awards: [await awardView(names[0]!, 100, spec.won), spec.two ? await awardView(names[1]!, 100, !spec.won) : null], ...spec })();
};
const LONG = dressed(['Maximiliane-Sophie', 'Bartholomäus XXIII']);
const gameOverFigures: LibraryCase = {
  ...overMeta, ...decl('game-over-figures'), title: 'Game over · both wobbles on the board',
  description: `Both players stand on the beach at the top of the result board in what they wore (#2809, #3259): the winner large with the cheering face, the loser smaller with the sad face, both alike and neutral when nobody won. One-set matches with the real award cards. ${NOTE}`,
  sources: [...overMeta.sources, src(`${C}result-figures.ts`, 'createResultFigures', '.board-figures'), { file: 'src/render/skins/item-image.ts', symbol: 'drawResultWobble' }],
  obligations: ['The hop and the breathing are CSS animations; with reduced motion the figures stand still.'],
  capabilities: 'Real overlay factory and the wobble renderer of the game.',
  expectations: [
    { state: 'clear-win', selector: '.board-figure[data-place="winner"]:first-child + [data-place="loser"]', act: figures({ won: true, score: oneSet(15, 4) }) },
    { state: 'close-win', selector: '.board-figure[data-place="winner"]:first-child + [data-place="loser"]', act: figures({ won: true, score: oneSet(16, 14) }) },
    { state: 'loss', selector: '.board-figure[data-place="loser"]:first-child + [data-place="winner"]', act: figures({ won: false, score: oneSet(9, 15) }) },
    { state: 'long-names', selector: '#gameover.twoawards .board-figure[data-place="winner"]', act: figures({ won: true, two: true, mode: '2p', participants: LONG, score: oneSet(15, 11) }) },
    { state: 'no-winner', selector: '.board-figure[data-place="even"] + [data-place="even"]', act: figures({ won: false, mode: '2p', awards: [null, null], score: givenUp(null, [[6, 9]]) }) },
    { state: 'purist', selector: '.board-figure[data-place="winner"]', absent: '.award', act: figures({ won: true, purist: true, participants: PLAIN, score: oneSet(15, 4) }) },
  ],
  async mount(fixture) { await mountGameOverCase(fixture, {}); await figures({ won: true, score: oneSet(15, 4) })(); },
};

// ---------------------------------------------------------------- Menu button, touch controls, control hint
const menuButton: LibraryCase = {
  ...decl('menu-button'), presentation: 'atom', title: 'Menu button · text, in-match burger, close, hidden', group: 'Controls',
  description: 'The root #menubtn inside the shared toolbar. CSS keys the button by its id, so it is one real node whose states are switched by the production classes: the "Menu" pill, the in-match burger, the close glyph while the menu is open, and hidden.',
  sources: [{ file: 'index.html', symbol: '#menubtn', selector: '#menubtn' }, src(`${C}app-controls.ts`, 'mountAppControls', '#app-controls')],
  owners: ['menubtn'],
  obligations: ['The class switches are applied by the app menu adapter (ui/menu-nav), which needs the whole game; here the production classes are set directly.'],
  capabilities: 'Real toolbar factory; the button emits fixture.menu-request when clicked.',
  expectations: [
    { state: 'menu', selector: '#app-controls #menubtn:not(.in-match):not(.hidden) .mb-text', act: () => buttonClasses() },
    { state: 'in-match', selector: '#menubtn.in-match:not(.is-close):not(.hidden) .mb-burger', act: () => buttonClasses('in-match') },
    { state: 'close', selector: '#menubtn.in-match.is-close .mb-x', act: () => buttonClasses('in-match', 'is-close') },
    { state: 'hidden', selector: '#menubtn.hidden', act: () => buttonClasses('hidden') },
  ],
  async mount(fixture) {
    showToolbar(settingsFixture(fixture, 'default').ctx);
    hideMenu();
  },
};
function buttonClasses(...classes: string[]): void {
  const button = document.getElementById('menubtn')!;
  button.classList.remove('in-match', 'is-close', 'hidden');
  button.classList.add(...classes);
}

const touchSticks: LibraryCase = {
  ...decl('touch-sticks'), presentation: 'atom', title: 'Touch controls · sticks, cross and jump button', group: 'Controls',
  description: 'The two floating stick boxes, the cross of four arrows (one person with the stick setting) and the jump button as the input layer shows them.',
  sources: [src(`${U}touch-sticks.ts`, 'mountTouchSticks', '#stick / #stick2 / #jumpbtn'), { file: 'src/input/stick.ts', symbol: 'attachStick (idle / active / pressed classes)' }],
  owners: ['touch-sticks'], obligations: ['Pointer tracking and knob movement belong to the input layer; only the idle visuals are catalogued.'],
  capabilities: 'Real mount; the idle / pressed classes are the ones src/input/stick.ts toggles.',
  expectations: [
    { state: 'sticks', selector: '#stick.stickbox.idle .knob' }, { state: 'sticks', selector: '#stick2.stickbox.idle .knob' },
    { state: 'cross', selector: '#stick.stickbox.tj-cross.go-u .crossart .d', act: () => { document.documentElement.classList.add('crouch-move'); document.getElementById('stick')!.classList.add('fixed', 'tj-stick', 'tj-cross', 'go-u'); } },
    { state: 'jump-button', selector: '#jumpbtn.jumpbtn.idle' },
    { state: 'jump-button', selector: '#jumpbtn.pressed', act: () => document.getElementById('jumpbtn')!.classList.add('pressed') },
  ],
  async mount() {
    const { mountTouchSticks } = await import('../../../src/ui/screens/touch-sticks');
    mountTouchSticks(); hideMenu();
    for (const id of ['stick', 'stick2', 'jumpbtn']) document.getElementById(id)!.classList.add('idle');
  },
};

type WheelModule = typeof import('../../../src/ui/components/reaction-wheel');
let picker: { wheel: ReturnType<WheelModule['mountReactionWheel']>; opener: HTMLElement; centreOf: WheelModule['centreOf'] } | null = null;
const pickerState = (state: 'closed' | 'open' | 'locked') => (): void => {
  const { wheel, opener, centreOf } = picker!;
  const { x, y } = centreOf(opener);
  wheel.render({ open: state !== 'closed', slot: state === 'open' ? 1 : null, waitMs: state === 'locked' ? 1500 : 0, x, y, touch: true, grid: true });
};
const reactionPickerTouch: LibraryCase = {
  ...decl('reaction-picker-touch'), presentation: 'atom', title: 'Touch controls · reaction picker', group: 'Controls',
  description: 'The touch reaction opener in the top control column under the menu button (#2197) and the picker it opens: closed, open with an aimed reaction, and locked by the cooldown. The picker opens at the opener, so one thumb taps or slides to a reaction. Opener and slots show drawings (#1107); each slot is named by its reaction.',
  sources: [src(`${U}touch-sticks.ts`, 'mountTouchSticks', '#react-btn'), src(`${C}reaction-wheel.ts`, 'mountReactionWheel (touch)', '.reaction-wheel.touch')],
  owners: ['react-btn'],
  obligations: ['The press, slide and release gesture belongs to src/app/reaction-controller.ts and its unit tests; the catalog shows the resulting views.'],
  capabilities: 'Real opener and real picker, anchored at the opener the way the reaction controller anchors it.',
  expectations: [
    { state: 'closed', selector: '#react-btn.reactbtn:not([hidden])', act: pickerState('closed') },
    { state: 'closed', selector: '#react-btn > .inline-icon[data-icon="achievement:bubble"][aria-hidden=true] > svg' },
    { state: 'open', selector: '.reaction-wheel.touch:not([hidden]) .reaction-slot.on', act: pickerState('open') },
    { state: 'open', selector: '.reaction-wheel.touch:not([hidden]) .reaction-slot.on[aria-label]', role: 'menuitem' },
    { state: 'locked', selector: '.reaction-wheel.touch.locked .reaction-wait', act: pickerState('locked') },
  ],
  async mount({ card }) {
    const { mountTouchSticks } = await import('../../../src/ui/screens/touch-sticks');
    const wheelModule = await import('../../../src/ui/components/reaction-wheel');
    mountTouchSticks(); hideMenu();
    const opener = document.getElementById('react-btn')!;
    opener.hidden = false;
    picker = { wheel: wheelModule.mountReactionWheel(document.body, slot => { card.dataset.reaction = String(slot); }), opener, centreOf: wheelModule.centreOf };
    pickerState('open')();
  },
};

let hint: import('../../../src/ui/screens/control-hint').ControlHintHandle | null = null;
const hintState = (state: { pad?: boolean; tilt?: boolean; stick?: boolean; fixed?: boolean; held?: boolean; off?: boolean; sides?: import('../../../src/ui/screens/control-hint').HintSides } = {}) => (): void => {
  const h = hint!;
  h.setSides(state.sides ?? null, DEFAULT_BINDINGS);
  h.setGamepad(!!state.pad); h.setTilt(!!state.tilt); h.setTouchJump(state.stick ? 'stick' : 'button'); h.setTouchLayout(!!state.fixed);
  h.el.classList.toggle('held', !!state.held);
  h.el.classList.toggle('off', !!state.off);
};
const controlHint: LibraryCase = {
  ...decl('control-hint'), title: 'Control hint · start-of-match overlay', group: 'Screens',
  description: 'The hint shown for three seconds after a match starts: keyboard keys, gamepad, tilt, the stick-up jump variant, the fixed touch layout, the first match of a new player (held until the first touch: larger, on a dark plate, both boxes on the own half), two people at one device (one legend per court half with the controls of the device on that side: two keyboard sets, and a pad beside a touch player) and the faded-out state. It is one fixed layer, so the states switch the production classes. In a team match (2v2) each person has a legend on their side.',
  sources: [src(`${U}control-hint.ts`, 'mountControlHint', '#ctrlhint')], owners: ['ctrlhint'],

  obligations: ['The 3 s auto fade and the first-match release check are timers in flash(); the catalog shows the resulting classes. Touch glyphs need a coarse pointer, which this desktop frame does not have.'],
  capabilities: 'Real hint factory without the flash timer.',
  expectations: [
    { state: 'keyboard', selector: '#ctrlhint:not(.off):not(.pad):not(.tilt) .kbonly .key', act: hintState() },
    { state: 'gamepad', selector: '#ctrlhint.pad .padonly .inline-icon svg[aria-hidden="true"]', act: hintState({ pad: true }) },
    { state: 'tilt', selector: '#ctrlhint.tilt .tiltonly', act: hintState({ tilt: true }) },
    { state: 'stick-jump', selector: '#ctrlhint.tj-stick .tjs', act: hintState({ stick: true }) },
    { state: 'fixed-layout', selector: '#ctrlhint.fixedctl', act: hintState({ fixed: true }) },
    { state: 'first-match', selector: '#ctrlhint.held:not(.off) .kbonly .key', act: hintState({ held: true }) },
    { state: 'two-players', selector: '#ctrlhint.two #hintP2:not([hidden]) .hintrow .key', act: hintState({ sides: ['wasd', 'arrows'] }) },
    { state: 'two-mixed', selector: '#ctrlhint.two #hintP2:not([hidden]) .key .inline-icon svg[aria-hidden="true"]', act: hintState({ sides: ['gamepad', 'touch'] }) },
    { state: 'team-pair', selector: '#ctrlhint.two #hintP1 .hintset:nth-child(2) .key', absent: '#hintP2:not([hidden])', act: hintState({ sides: [['wasd', 'arrows'], []] }) },
    { state: 'team-four', selector: '#ctrlhint.two #hintP2 .hintset:nth-child(2) .key', act: hintState({ sides: [['gamepad', 'wasd'], ['arrows', 'gamepad']] }) },
    { state: 'off', selector: '#ctrlhint.off', act: hintState({ off: true }) },
  ],
  async mount() {
    const { mountControlHint } = await import('../../../src/ui/screens/control-hint');
    hint = mountControlHint(); hideMenu();
    hint.el.classList.remove('off');
  },
};

// ---------------------------------------------------------------- Match hints on a phone, one at a time
let phoneHints: { pictures: import('../../../src/ui/screens/control-hint').ControlHintHandle; turn: import('../../../src/ui/components/rotate-hint').RotateHintHandle } | null = null;
const matchHints: LibraryCase = {
  ...decl('match-hints'), title: 'Match hints · one at a time on a phone', group: 'Screens',
  description: 'The order of the hints in the first match on an upright phone (#3158): the pictures for Move and Jump, then the hint to turn the phone, then the help line. A hint waits until the one before it has gone, so none covers another.',
  sources: [src(`${U}control-hint.ts`, 'mountControlHint', '#ctrlhint'), src(`${C}rotate-hint.ts`, 'mountRotateHint', '#rotate-hint'), src('src/ui/mode-defaults.ts', 'renderControlHelp', '#help')], owners: ['ctrlhint', 'rotate-hint'],
  obligations: ['The end of the pictures (first ball touch or 3 s) and the phone size class come from the match; here each state starts its step directly.'],
  capabilities: 'Real hint factories, help text and styles; the close X runs its production handler.',
  expectations: [
    { state: 'pictures', selector: '#ctrlhint.on.held:not(.off) .ghoststick', absent: '#rotate-hint:not([hidden])' },
    { state: 'turn-phone', selector: '#rotate-hint:not([hidden])', text: key('menu.rotateHint'), absent: '#ctrlhint.on', act: () => { phoneHints!.pictures.flash(false); syncTurnHint(); } },
    { state: 'help-line', selector: '#help .touch', text: key('menu.help.touch.soloFixed'), absent: '#ctrlhint.on, #rotate-hint:not([hidden])', act: () => { phoneHints!.pictures.flash(false); syncTurnHint(); click('#rotate-hint-close'); } },
  ],
  async mount() {
    const [{ mountControlHint }, { mountRotateHint }, { renderControlHelp }] = await Promise.all([import('../../../src/ui/screens/control-hint'), import('../../../src/ui/components/rotate-hint'), import('../../../src/ui/mode-defaults')]);
    hideMenu();
    const help = document.getElementById('help')!; help.style.display = '';
    renderControlHelp({ mode: 'bot', two: false, touchJump: 'button', touchFixed: true, devices: ['touch', null], tiltDenied: false, bindings: DEFAULT_BINDINGS });
    const pictures = mountControlHint();
    pictures.setSelectedDevice('touch', DEFAULT_BINDINGS); pictures.setTouchLayout(true);
    phoneHints = { pictures, turn: mountRotateHint(document.body) };
    pictures.flash(true, () => false); syncTurnHint();
  },
};
const syncTurnHint = (): void => phoneHints!.turn.update(!phoneHints!.pictures.showing(), true);

// ---------------------------------------------------------------- Dialogs and boot chrome
let reopen: () => void = () => {};
const navigationLeave: LibraryCase = {
  ...decl('navigation-leave'), presentation: 'atom', title: 'Navigation leave · confirmation dialog', group: 'Feedback',
  description: 'The modal that asks whether to leave the running match when navigating away. Stay keeps the match and returns focus; Leave confirms. Escape counts as Stay.',
  sources: [src(`${C}navigation-leave.ts`, 'mountNavigationLeave', '#navigation-leave')], owners: ['navigation-leave'],
   obligations: ['Which navigations ask is decided by the navigation coordinator, not by the dialog.'],
  capabilities: 'Real dialog; the decision is emitted as navigation.answer.',
  expectations: [
    { state: 'open', selector: '#navigation-leave[open] #navigation-stay', role: 'button', text: key('screens.navigation.stay'), focused: true },
    { state: 'open', selector: '#navigation-leave[open] #navigation-confirm-leave', text: key('screens.navigation.leave') },
    { state: 'stay', selector: '#navigation-leave:not([open])', act: () => click('#navigation-stay') },
    { state: 'leave', selector: '#navigation-leave:not([open])', act: () => { reopen(); click('#navigation-confirm-leave'); } },
    { state: 'closed', selector: '#navigation-leave:not([open])', act: () => (document.getElementById('navigation-leave') as HTMLDialogElement).close() },
  ],
  async mount(fixture) {
    const { mountNavigationLeave } = await import('../../../src/ui/components/navigation-leave');
    hideMenu();
    const dialog = mountNavigationLeave(document.body);
    reopen = () => dialog(leave => fixture.emit({ name: 'navigation.answer', value: leave }));
    reopen();
  },
};

const bootError: LibraryCase = {
  ...decl('boot-error'), presentation: 'atom', title: 'Boot error · visible failure notice', group: 'Feedback',
  description: 'The full-screen alert shown when the app fails to start, so the page never stands without a menu and without a message; its button reloads the page. The fixture triggers the production reportBootFailure(); the console error is expected.',
  sources: [src('src/app/boot-error.ts', 'reportBootFailure / bootMessage', '#boot-error')], owners: ['boot-error'],
   obligations: ['The English fallback text applies when the language layer throws or has no table (a failed language chunk, #2150); it is unit-tested and covered by tests/visual/boot-error.spec.ts, not shown.'],
  capabilities: 'Real boot-error function in the frame; console.error is silenced for this call.',
  expectations: [
    { state: 'alert', selector: '#boot-error[role="alert"]', text: key('boot.error', { detail: 'fixture failure' }) },
    { state: 'alert', selector: '#boot-error button', text: key('boot.reload') },
  ],
  async mount() {
    const { reportBootFailure } = await import('../../../src/app/boot-error');
    const real = console.error; console.error = () => {};
    try { reportBootFailure(new Error('fixture failure')); } finally { console.error = real; }
  },
};

const boardHosts: LibraryCase = {
  ...decl('board-hosts'), presentation: 'atom', title: 'Board · game overlay host beside the menu card', group: 'Controls',
  description: 'The beach board of #1204 on the game overlay host, inside a menu card specimen so both hosts stand side by side: same panel, ribbon, X and footer rules (base.css, typography.css, controls.css share them between .cardwrap and .board). Narrow with the X (pause), default without an X (result, online end), wide without an X and without a footer (bracket body).',
  sources: [src(`${C}board.ts`, 'boardHtml', '.board-host > .board')], owners: ['board-hosts'],
   obligations: ['On screen the host fills the viewport over a dim; the specimen places it in the flow to show all sizes at once.'],
  capabilities: 'Production boardHtml() and setBoardTitle() with sample body and footer markup.',
  expectations: [
    { state: 'narrow', selector: '[data-board="narrow"] .board.narrow:has(> .board-foot .primary) > .pclose', role: 'button' },
    { state: 'default', selector: '[data-board="default"] .board:not(.narrow):not(.wide) > .board-foot', absent: '[data-board="default"] .pclose' },
    { state: 'wide', selector: '[data-board="wide"] .board.wide > .board-body', absent: '[data-board="wide"] .board-foot' },
    { state: 'title-text', selector: '[data-board="title-text"] .board > .ptitle > h1:not([data-i18n])', text: 'Lena gewinnt!' },
  ],
  async mount({ card }) {
    const [{ boardHtml, setBoardTitle }, { applyI18n }] = await Promise.all([import('../../../src/ui/components/board'), import('../../../src/ui/i18n-dom')]);
    const root = specimen(card, 'Board hosts');
    const body = '<p>Lorem ipsum: the scrolling body of the board.</p>';
    const foot = '<div class="left"><button class="danger" type="button">Aufgeben</button></div><button class="primary" type="button">Weiter</button>';
    const boards = [
      ['narrow', boardHtml({ id: 'lib-board-narrow', titleKey: 'menu.pause.title', size: 'narrow', close: { id: 'lib-board-close', labelKey: 'menu.pause.resume' }, body, foot })],
      ['default', boardHtml({ id: 'lib-board-default', titleKey: 'menu.pause.title', body, foot })],
      ['wide', boardHtml({ id: 'lib-board-wide', titleKey: 'menu.pause.title', size: 'wide', body })],
      ['title-text', boardHtml({ id: 'lib-board-title', titleKey: 'menu.pause.title', body, foot })],
    ] as const;
    for (const [name, html] of boards) {
      const cell = document.createElement('div'); cell.dataset.board = name; cell.style.margin = '40px 0'; cell.innerHTML = html;
      const host = cell.firstElementChild as HTMLElement;
      host.hidden = false; host.style.position = 'relative'; host.style.inset = 'auto'; host.style.minHeight = '220px';   // in the flow, not over the viewport
      root.append(cell);
    }
    applyI18n(root);
    // A title that changes per render (the result's winner, an online pause state) replaces the static key after the language pass.
    setBoardTitle(root.querySelector<HTMLElement>('#lib-board-title')!, 'Lena gewinnt!');
    applyI18n(root);   // a later language pass must keep it
  },
};

const menuBrand: LibraryCase = {
  ...decl('menu-brand'), presentation: 'atom', title: 'Menu brand · logo behind the home and its cards', group: 'Screens',
  description: 'The persistent logo (LOGO_HTML wordmark with the spinning ball and tagline) outside the routed home screen: visible on home, kept inert behind home-backed cards, hidden on every other screen.',
  sources: [src(`${C}menu-brand.ts`, 'createMenuBrand / brandAfterShow', '#m-brand'), src(`${C}logo.ts`, 'LOGO_HTML / logoWord / bindLogoSpin', '.logo')], owners: ['m-brand'],
   obligations: ['The idle scene behind the logo is a canvas composition (see the canvas cases).'],
  capabilities: 'Real main-menu factory (which owns #m-brand and the logo) driven through createMenuBrand().',
  expectations: [
    { state: 'home', selector: '#m-brand:not([hidden]):not([inert]) .logo[role="img"]', attribute: ['aria-label', 'Wobble Beach'], act: () => brandCtl!.show('m-step1') },
    { state: 'behind-card', selector: '#m-brand:not([hidden])[inert]', act: () => brandCtl!.show('m-settings') },
    { state: 'hidden', selector: '#m-brand[hidden]', act: () => brandCtl!.show('m-pause') },
  ],
  async mount(fixture) {
    const [{ createMenuBrand }, model] = await Promise.all([
      import('../../../src/ui/components/menu-brand'), screenModel(fixture, {}),
    ]);
    const menu = mountHomeMenu(model.ctx, menuRoot());
    model.ctx.router.show('m-step1');
    menu.render();
    brandCtl = createMenuBrand(document.getElementById('m-brand')!, menuRoot());
    brandCtl.show('m-step1');
  },
};
let brandCtl: ReturnType<typeof import('../../../src/ui/components/menu-brand').createMenuBrand> | null = null;

export const chrome: LibraryCase[] = [
  pauseOverview, pauseActions, pauseGiveUp, pauseWho, pauseOnline, tourRunning, tourConflict, tourFinished, tourPodium, tourAbortConfirm, tourDouble, tiltHud, rotateHint, gameOverButtons, gameOverAwards, gameOverFigures,
  menuButton, touchSticks, reactionPickerTouch, matchHints, controlHint, navigationLeave, bootError, boardHosts, menuBrand,
];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = chrome;
