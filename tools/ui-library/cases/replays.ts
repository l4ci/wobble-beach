import { decl } from './replays.decl';
export { order } from './replays.decl';
import type { LibraryCase, StateExpectation } from '../types';
import { cardRoot, screenSrc as src } from '../case-setup';
import type { ReplayDoc, ReplayVerdict } from '../../../src/storage/replay-codec';
import { cur, serviceModel, setCurrent, type ServiceOptions } from '../net-fixture';
import { click, fastConfirm, wait } from '../acts';
import { replayFixture } from '../../../tests/support/replay-fixture';
import { t, type TextKey } from '../../../src/i18n';

const key = (path: TextKey, params?: Record<string, string | number>) => () => t(path, params);
const menuRoot = (): HTMLElement => document.getElementById('menu')!;
const NOTE = 'View fixture: valid in-memory replay documents; list, delete, open and share are controlled ports whose actions are captured as events. Playback itself is a controlled view, not a re-simulation.';

/** Three real, valid ReplayDocs differing only in id and age; verdicts are assigned by id so the list shows each outcome. */
function docs(count = 3): ReplayDoc[] {
  const { doc } = replayFixture(240);
  const marks = [{ tick: 60, side: 0 as const, score: [1, 0] as [number, number] }, { tick: 150, side: 1 as const, score: [1, 1] as [number, number] }];
  return ['r-ok', 'r-checksum', 'r-invalid'].slice(0, count).map((id, i) => ({ ...doc, id, createdAt: doc.createdAt - i * 3_600_000, marks, names: [['Sunny', 'Ocean'], ['Ada', 'Bo'], ['Cy', 'Di']][i] as [string, string] }));
}
/** The longest list a signed-in account keeps (ACCOUNT_REPLAY_MAX): twenty playable rows ten minutes apart, far taller than the panel. */
function longDocs(count = 20): ReplayDoc[] {
  const [base] = docs(1);
  return Array.from({ length: count }, (_, i) => ({ ...base!, id: `r-long-${i}`, createdAt: base!.createdAt - i * 600_000 }));
}
/** The most this device keeps (MAX_ENTRIES in storage/replay-store.ts): five rows, the store is full. */
function fullDocs(): ReplayDoc[] { return longDocs(5).map(doc => ({ ...doc, id: doc.id.replace('long', 'full') })); }
/**
 * One row of every kind (#2612), ten minutes apart so they share a day: a bot win and loss (stripe and word), an online match that
 * stores the player's side (a loss), an online match without it with flags and a neutral stripe, a tournament match, two very long names, and an old replay that cannot play and carries none of the
 * optional data (no countries, no public ids).
 */
function rowDocs(): ReplayDoc[] {
  const [base] = docs(1), at = (n: number) => base!.createdAt - n * 600_000;
  const row = (id: string, n: number, patch: Partial<ReplayDoc>): ReplayDoc => ({ ...base!, id, createdAt: at(n), ...patch });
  const rules = (mode: ReplayDoc['rules']['mode'], level?: number): ReplayDoc['rules'] => ({ ...base!.rules, mode, ...(level === undefined ? {} : { level }) });
  return [
    row('r-win', 0, { names: ['Sunny', 'Ocean'], rules: rules('bot', 1), sets: [2, 0], score: [21, 9] }),
    row('r-loss', 1, { names: ['Sunny', 'Ocean'], rules: rules('bot', 2), sets: [0, 2], score: [12, 21] }),
    row('r-neutral', 2, { names: ['Marlin', 'Skipper'], rules: rules('online'), countries: ['DE', 'NL'], sets: [1, 2], score: [18, 21] }),
    row('r-online-own', 2.5, { names: ['Marlin', 'Skipper'], rules: rules('online'), countries: ['DE', 'NL'], sets: [2, 1], score: [21, 17], ownSide: 1 }),
    row('r-tour-own', 2.8, { names: ['Sunny', 'Coral'], rules: rules('tournament'), tournament: { round: 'Final', matchIndex: 6 }, sets: [2, 0], score: [21, 15], ownSide: 0 }),
    row('r-tour', 3, { names: ['Sunny', 'Coral'], rules: rules('tournament'), tournament: { round: 'Semifinal', matchIndex: 0 }, sets: [2, 1], score: [21, 17] }),
    row('r-long-names', 4, { names: ['Extraordinarily Long Player Name', 'Another Remarkably Long Opponent Name'], rules: rules('2p'), sets: [2, 1], score: [21, 19] }),
    row('r-old', 5, { names: ['Sunny', 'Ocean'], rules: rules('bot', 0), sets: [2, 0], score: [21, 3] }),
  ];
}
const VERDICTS: Record<string, ReplayVerdict> = { 'r-ok': 'ok', 'r-checksum': 'checksum', 'r-invalid': 'invalid', 'r-old': 'checksum' };

async function mountReplays(fixture: Parameters<LibraryCase['mount']>[0], options: ServiceOptions): Promise<void> {
  const [{ mountReplays }, svc] = await Promise.all([import('../../../src/ui/screens/replays'), serviceModel(fixture, options)]);
  const handle = mountReplays(cardRoot(), svc.ctx);
  svc.ctx.router.register(handle.def, handle.el);
  svc.ctx.router.show('m-replays');
  handle.render();
  setCurrent({ ...svc, render: () => handle.render() });
}
const sources = [src('replays.ts', 'mountReplays / replayList', '#replays-list'), { file: 'src/storage/replay-codec.ts', symbol: 'ReplayVerdict' }];
const listCase = (id: string, title: string, description: string, options: ServiceOptions, expectations: StateExpectation[], obligations: string[] = []): LibraryCase => ({
  ...decl(id), title, group: 'Screens', description: `${description} ${NOTE}`, sources, owners: ['m-replays'], expectations,
  obligations: ['Account-synced replay lists and server-side sharing are not exercised.', ...obligations],
  capabilities: 'Real replays factory; no network, clipboard or download.', mount: fixture => mountReplays(fixture, options),
});
const flag = (patch: { refused?: boolean; offline?: boolean }) => (): void => { Object.assign(cur().flags, patch); cur().render(); };

// Share (#2644): the row's Share opens the panel; only the panel's yes reaches the share port. Each act works from a closed or an open panel.
const shown = (selector: string): boolean => !(document.querySelector(selector) as HTMLElement).hidden;
const askShare = (): void => { if (!shown('#rp-share')) click('[data-replay-share]'); };
const publish = async (): Promise<void> => { askShare(); if (shown('#rp-share-go')) click('#rp-share-go'); await wait(150); };
const shareLink = (): string => `${location.origin}/replay/r-ok`;
const shareCase = (id: string, mode: 'ok' | 'too-large' | 'try-later', expectations: StateExpectation[], extra: string): LibraryCase => listCase(id, `Replays · share ${expectations.at(-1)!.state}`, `Share outcome: ${extra}`,
  { docs: docs(1), verdicts: VERDICTS, replayFlags: { share: mode } }, expectations,
  ['A successful copy is unreachable by design: the fixture denies the real clipboard, so the production share panel reports the failed copy.']);
const shareToast = (state: string, text: TextKey): StateExpectation[] => [{ state, selector: '#toast.show', text: key(text), absent: '#rp-share:not([hidden])', act: publish }];

const replayCases: LibraryCase[] = [
  listCase('replays-empty', 'Replays · empty', 'No recordings yet.', { docs: [] }, [{ state: 'empty', selector: '#replays-list p' }]),
  listCase('replays-one', 'Replays · one replay', 'A single playable recording.', { docs: docs(1), verdicts: VERDICTS },
    [{ state: 'one', selector: '#replays-list article:only-of-type [data-replay-open]:not(:disabled)' }]),
  listCase('replays-long', 'Replays · long list', 'Twenty recordings, the most a signed-in account keeps: more than the panel holds, so the panel body scrolls to the last one. The note under the list says the account keeps twenty and is full.', { docs: longDocs(), verdicts: VERDICTS, replayFlags: { account: true } },
    [{ state: 'long', selector: '#replays-list .rp-group:last-child article:last-child' }, { state: 'long', selector: '#replays-keeps.full', text: key('screens.replays.keepsAccount', { n: 20 }) }]),
  listCase('replays-full', 'Replays · full device store', 'Five recordings, the most this device keeps: the note under the list says so and is set apart, because the oldest goes when the next match ends.', { docs: fullDocs(), verdicts: VERDICTS },
    [{ state: 'full-store', selector: '#replays-keeps.full', text: key('screens.replays.keepsLocal', { n: 5 }) }]),
  listCase('replays-rows', 'Replays · every kind of row', 'A list of rows: a bot win and loss, an online replay that knows the own side and shows a loss (#2641), a neutral online row of an older replay with flags and a trophy on the winner, a tournament match that knows the own side (a win) and one that does not (#2641), very long names and an old replay under its own heading.', { docs: rowDocs(), verdicts: VERDICTS },
    [
      { state: 'many', selector: '#replays-list .rp-group:nth-child(2) .rp-day', text: key('screens.replays.groupOld') },
      { state: 'win', selector: '[data-replay-open="r-win"] .rp-res', text: key('screens.replays.win'), absent: '[data-replay-open="r-win"] .rp-won' },
      { state: 'loss', selector: '.rp-row.rp-l [data-replay-open="r-loss"] .rp-res', text: key('screens.replays.loss') },
      { state: 'online-own-side', selector: '.rp-row.rp-l [data-replay-open="r-online-own"] .rp-res', text: key('screens.replays.loss') },
      { state: 'neutral-winner', selector: '[data-replay-open="r-neutral"] .rp-title .rp-name:last-child .rp-won', absent: '[data-replay-open="r-neutral"] .rp-res, [data-replay-open="r-neutral"] .rp-name:first-child .rp-won' },
      { state: 'neutral-winner', selector: '[data-replay-open="r-neutral"] .flag-icon' },
      { state: 'tournament-own-side', selector: '.rp-row.rp-w [data-replay-open="r-tour-own"] .rp-res', text: key('screens.replays.win'), absent: '[data-replay-open="r-tour"] .rp-res' },
      { state: 'tournament', selector: '[data-replay-open="r-tour"] .rp-mode', text: () => `${t('menu.main.quickTour')} · ${t('screens.replays.round', { round: 'Semifinal', n: 1 })}` },
      { state: 'long-names', selector: '[data-replay-open="r-long-names"] .rp-title' },
      { state: 'old-no-optional', selector: 'article[data-unplayable] [data-replay-open="r-old"]:disabled', absent: 'article[data-unplayable] .flag-icon' },
      { state: 'old-no-optional', selector: 'article[data-unplayable] .rp-old', text: key('screens.replays.unplayable') },
      { state: 'focused', selector: '[data-replay-open="r-win"]', focused: true, act: () => { (document.querySelector('[data-replay-open="r-win"]') as HTMLElement).focus(); } },
    ]),
  listCase('replays-list', 'Replays · list, notices and delete confirmation', 'Playable entries with open, share and a delete that arms a countdown.', { docs: docs(2), verdicts: VERDICTS },
     [
      { state: 'playable', selector: '[data-replay-open]:not(:disabled)' },
      { state: 'offline-notice', selector: '#replays-offline:not([hidden])', act: flag({ offline: true }) },
      { state: 'refused-notice', selector: '#replays-notice:not([hidden])', act: flag({ refused: true }) },
      { state: 'delete-armed', selector: '#rp-del-0-go:disabled:not([hidden])', act: () => click('#rp-del-0') },
      { state: 'delete-ready', selector: '#rp-del-0-go:not(:disabled):not([hidden])', act: async () => { click('#rp-del-0-cancel'); await fastConfirm('#rp-del-0'); } },
      { state: 'delete-cancelled', selector: '#rp-del-0:not([hidden])', absent: '#rp-del-0-go:not([hidden])', act: () => click('#rp-del-0-cancel') },
    ], ['The five second delete countdown is fast-forwarded 50x only while a state is verified; t4.spec.ts exercises the real timer.']),
  listCase('replays-verdict', 'Replays · verdicts', 'Re-simulation verdicts ok, checksum (sim changed) and invalid: unplayable entries get a notice and disabled open/share.', { docs: docs(3), verdicts: VERDICTS },
     [
      { state: 'ok', selector: '#replays-list article:not([data-unplayable]) [data-replay-open="r-ok"]:not(:disabled)' },
      { state: 'checksum', selector: '#replays-list article[data-unplayable] [data-replay-open="r-checksum"]:disabled' },
      { state: 'invalid', selector: '#replays-list article[data-unplayable] [data-replay-share="r-invalid"]:disabled' },
    ]),
  shareCase('replays-share-denied', 'ok', [
    { state: 'ask', selector: '#rp-share:not([hidden]) #rp-share-text', text: key('screens.replays.shareExplain'), absent: '#rp-share-made:not([hidden]), #replays-list:not([hidden])', act: askShare },
    { state: 'ask', selector: '#rp-share-go:not([hidden]):not(:disabled)', text: key('screens.replays.shareGo') },
    { state: 'cancelled', selector: '#replays-list:not([hidden]) [data-replay-share]', absent: '#rp-share:not([hidden])', act: () => { askShare(); click('#rp-share-cancel'); } },
    { state: 'clipboard-denied', selector: '#rp-share-status:not([hidden])', text: key('screens.replays.copyFailed'), absent: '#rp-share-go:not([hidden])', act: publish },
    { state: 'clipboard-denied', selector: '#rp-share-link', text: shareLink },
    { state: 'copy-again', selector: '#rp-share-copy:not([hidden])', text: key('screens.replays.copy'), act: async () => { await publish(); click('#rp-share-copy'); await wait(50); } },
    { state: 'copy-again', selector: '#rp-share-link', text: shareLink },
  ], 'the panel explains what becomes public and asks; Cancel publishes nothing. After the yes the link resolves but the frame denies the real clipboard, so the panel says the link exists and keeps it to select or copy again.'),
  shareCase('replays-share-too-large', 'too-large', shareToast('too-large', 'screens.replays.tooLarge'), 'the server answers 413 after the yes.'),
  shareCase('replays-share-try-later', 'try-later', shareToast('try-later', 'screens.replays.tryLater'), 'the server answers 429 after the yes.'),
];

// ---------------------------------------------------------------- Viewer
const PUBLIC_ID = 'SunnySunnySunnySunny01';
interface ViewerView { tick: number; length: number; playing: boolean; loading: boolean; doc: ReplayDoc | null }
const viewerCase: LibraryCase = {
  ...decl('replay-viewer'), title: 'Replay viewer · transport, marks and seek', group: 'Screens',
  description: `Real viewer controls over a controlled playback view: timeline pointer and keyboard seek, point marks, play/pause, loading and hide/show controls. ${NOTE}`,
  sources: [src('replay-viewer.ts', 'mountReplayViewer', '#m-replay-viewer')], owners: ['m-replay-viewer'],

  obligations: ['The replayed canvas scene behind the controls is not part of this frame.', 'A real re-simulation seek is covered by the existing replay-viewer visual spec, not by this view fixture.'],
  capabilities: 'Real viewer factory; playback port updates tick locally.',
  expectations: [
    { state: 'paused', selector: '#replay-toggle[aria-pressed="false"]' },
    { state: 'playing', selector: '#replay-toggle[aria-pressed="true"]', act: () => click('#replay-toggle') },
    { state: 'loading', selector: '#replay-loading:not([hidden])', act: () => viewer().patch({ loading: true }) },
    { state: 'loading', selector: '#replay-toggle:disabled' },
    { state: 'seeked', selector: '#replay-time', text: '0:15 / 1:00', act: () => viewer().patch({ loading: false, tick: 900 }) },
    { state: 'marks', selector: '#replay-marks .replay-mark[data-side="1"]' },
    { state: 'controls-shown', selector: '#replay-hide', absent: '#replay-show:not([hidden])' },
    { state: 'controls-hidden', selector: '#replay-show:not([hidden])', absent: '#m-replay-viewer .control-bar:not([hidden])', act: () => click('#replay-hide') },
    // A replay recorded with public ids (#2365): Sunny's name links to the public profile, Ocean (no id) stays text.
    { state: 'player-links', selector: `#replay-players a.replay-player[href="#/p/${PUBLIC_ID}"]`, text: 'Sunny', absent: '#replay-players span.replay-player[href]',
      act: () => { click('#replay-show'); viewer().patch({ doc: { ...docs(1)[0]!, publicIds: [PUBLIC_ID, null] } }); } },
    { state: 'player-links', selector: '#replay-players span.replay-player', text: 'Ocean' },
  ],
  async mount(fixture) {
    const [{ mountReplayViewer }, svc] = await Promise.all([import('../../../src/ui/screens/replay-viewer'), serviceModel(fixture, { docs: docs(1) })]);
    const view: ViewerView = { tick: 0, length: 3600, playing: false, loading: false, doc: docs(1)[0] };
    const clamp = (tick: number) => Math.max(0, Math.min(view.length, Math.round(tick)));
    let render = (): void => {};
    svc.ctx.replayViewer = {
      get view() { return view; },
      toggle: () => { view.playing = !view.playing; svc.emit('replay.toggle'); }, pause: () => { view.playing = false; },
      seek: tick => { view.tick = clamp(tick); svc.emit('replay.seek', view.tick); }, step: n => { view.tick = clamp(view.tick + n); svc.emit('replay.step', n); },
      close: () => svc.emit('replay.close'),
    };
    const handle = mountReplayViewer(menuRoot(), svc.ctx);
    render = () => handle.render();
    svc.ctx.router.register(handle.def, handle.el);
    svc.ctx.router.show('m-replay-viewer');
    handle.render();
    viewerApi = { patch: patch => { Object.assign(view, patch); render(); } };
  },
};
let viewerApi: { patch(patch: Partial<ViewerView>): void } | null = null;
const viewer = () => { if (!viewerApi) throw new Error('Replay viewer is not mounted'); return viewerApi; };

export const replays: LibraryCase[] = [...replayCases, viewerCase];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = replays;
