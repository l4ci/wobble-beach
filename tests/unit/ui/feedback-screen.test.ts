import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FeedbackDraft, FeedbackOutcome, FeedbackUi } from '../../../src/ui/contracts/feedback';
import { loadLateTexts, t } from '../../../src/i18n';
import { mountFeedback } from '../../../src/ui/screens/feedback';
import { fakeDom } from './fake-dom';

let pickTab: (id: string) => void = () => {}, pickSender: (id: string | null) => void = () => {}, senders: { value: string | null; label: string }[] = [], chosen: unknown;
vi.mock('../../../src/ui/components/tab-row', () => ({ tabRow: (_el: unknown, _tabs: unknown, _active: string, onSelect: typeof pickTab) => { pickTab = onSelect; } }));
vi.mock('../../../src/ui/components/choice-strip', () => ({ choiceStrip: (_el: unknown, options: typeof senders, value: unknown, onPick: typeof pickSender) => { senders = options; chosen = value; pickSender = onPick; } }));
vi.mock('../../../src/ui/components/chips', () => ({ keepControlFocus: (_scope: unknown, rebuild: () => void) => rebuild() }));
beforeEach(() => loadLateTexts());
afterEach(() => vi.unstubAllGlobals());

const TECH = { version: '0.39.0', browser: 'Chrome 143, Windows', device: 'desktop', screen: '1280x800', lang: 'en', from: 'm-settings' } as const;
const MATCH = { id: 'r1', names: ['<b>Sunny</b>', 'Mia'], createdAt: Date.UTC(2026, 11, 30, 11, 15) } as never;

function setup(over: { account?: string | null; closed?: boolean; match?: null } = {}) {
  const { get, root } = fakeDom();
  let account = over.account === undefined ? { id: 'a1', name: 'Sunny' } : null, closed = over.closed ?? false, answer: (o: FeedbackOutcome) => void = () => {};
  const sent: FeedbackDraft[] = [], home = vi.fn();
  const port: FeedbackUi = {
    closed: () => closed, check: () => Promise.resolve(), account: () => account, attachment: from => ({ tech: { ...TECH, from }, match: over.match === null ? null : MATCH }),
    send: draft => { sent.push(draft); return new Promise(resolve => { answer = resolve; }); },
  };
  const el = get('m-feedback');
  const screen = mountFeedback(root, { router: { show: () => { el.hidden = false; } }, home: { to: home } }, port);
  el.hidden = true;
  const type = (text: string): void => { get('fb-text').value = text; get('fb-text').fire('input'); };
  return { get, screen, sent, el, type, tap: (id: string) => get(id).click(), signOut: () => { account = null; }, close: () => { closed = true; },
    reply: async (o: FeedbackOutcome) => { answer(o); await new Promise(resolve => { setTimeout(resolve); }); } };
}
const pressed = (f: ReturnType<typeof setup>): string => [1, 2, 3, 4, 5].filter(n => f.get(`fb-rate-${n}`).getAttribute('aria-pressed') === 'true').join();

it('takes a rating or a text, and a second tap clears the face', () => {
  const f = setup(); f.screen.open('m-settings');
  expect(f.get('fb-send').disabled).toBe(true);
  f.tap('fb-rate-4'); expect(pressed(f)).toBe('4'); expect(f.get('fb-send').disabled).toBe(false);
  f.tap('fb-rate-4'); expect(pressed(f)).toBe(''); expect(f.get('fb-send').disabled).toBe(true);
  f.type('  '); expect(f.get('fb-send').disabled).toBe(true);
  f.type('Nice'); expect(f.get('fb-send').disabled).toBe(false);
});
it('opens with a face tapped on another screen', () => {
  const f = setup(); f.screen.open('m-step1', 5);
  expect(pressed(f)).toBe('5');
});
it('is anonymous until the player picks the account', async () => {
  const f = setup(); f.screen.open('m-settings');
  expect(senders).toEqual([{ value: null, label: t('feedback.anonymous') }, { value: 'a1', label: 'Sunny' }]);
  expect(chosen).toBeNull();
  f.tap('fb-rate-3'); f.tap('fb-send'); await f.reply('failed');
  pickSender('a1'); f.tap('fb-send');
  expect(f.sent).toEqual([{ kind: 'feedback', account: null, text: '', rating: 3 }, { kind: 'feedback', account: 'a1', text: '', rating: 3 }]);
});
it('offers no sender without an account and says so', () => {
  const f = setup({ account: null }); f.screen.open('m-settings');
  expect(f.get('fb-sender').hidden).toBe(true);
  expect(f.get('fb-guest').hidden).toBe(false);
});
it('shows what goes with a bug report and sends exactly that, with the account', () => {
  const f = setup(); f.screen.open('m-settings'); f.tap('fb-rate-1'); pickTab('bug');
  expect(f.get('fb-rating').hidden).toBe(true);
  expect(f.get('fb-send').disabled, 'a rating is no bug report').toBe(true);
  expect(f.get('fb-account').textContent).toBe('Sunny');
  expect(f.get('fb-match').textContent).toMatch(/^<b>Sunny<\/b> \S+ Mia, .*2026/);
  expect(f.get('fb-browser').textContent).toBe(TECH.browser);
  expect(f.get('fb-device').textContent).toBe(`${t('feedback.device.desktop')}, 1280 x 800`);
  expect(f.get('fb-from').textContent).toBe(t('screens.title.settings'));
  f.type('Broken'); f.tap('fb-send');
  expect(f.sent).toEqual([{ kind: 'bug', account: 'a1', text: 'Broken', attachment: { tech: TECH, match: MATCH } }]);
});
it('says when there is no match and no account', () => {
  const f = setup({ account: null, match: null }); f.screen.open('m-settings'); pickTab('bug');
  expect(f.get('fb-match').textContent).toBe(t('feedback.noMatch'));
  expect(f.get('fb-account').textContent).toBe(t('feedback.noAccount'));
});
it('sends once for a double tap and keeps the tab while the message is on its way', async () => {
  const f = setup(); f.screen.open('m-settings'); f.type('Hi'); f.tap('fb-send'); f.tap('fb-send'); pickTab('bug');
  expect(f.sent).toHaveLength(1);
  expect(f.get('fb-send').textContent).toBe(t('feedback.sending'));
  expect(f.get('fb-attached').hidden).toBe(true);
  await f.reply('sent');
  expect(f.get('fb-form').hidden).toBe(true);
  expect(f.get('fb-status').textContent).toBe(t('feedback.sent'));
  expect(f.get('fb-text').value).toBe('');
});
it.each([['failed', 'feedback.failed'], ['too-many', 'feedback.tooMany']] as const)('keeps the draft after "%s", also over a visit of another screen', async (outcome, says) => {
  const f = setup(); f.screen.open('m-settings'); f.tap('fb-rate-2'); f.type('Hi'); f.tap('fb-send'); await f.reply(outcome);
  expect(f.get('fb-status').textContent).toBe(t(says));
  f.el.hidden = true; f.screen.open('m-settings');
  expect([f.get('fb-text').value, pressed(f), f.get('fb-status').textContent]).toEqual(['Hi', '2', '']);
});
it('is redrawn as signed out after a lost session, keeps the text and sends nothing by itself', async () => {
  const f = setup(); f.screen.open('m-settings'); f.type('Hi'); pickSender('a1'); f.tap('fb-send'); f.signOut(); await f.reply('signed-out');
  expect(f.get('fb-status').textContent).toBe(t('feedback.signedOut'));
  expect([f.get('fb-sender').hidden, f.get('fb-guest').hidden, f.get('fb-text').value]).toEqual([true, false, 'Hi']);
  expect(f.sent).toHaveLength(1);
  f.tap('fb-send'); expect(f.sent[1]).toMatchObject({ account: null, text: 'Hi' });
});
it('tells about a report that arrived without its replay, also when the answer came on another screen', async () => {
  const f = setup(); f.screen.open('m-settings'); pickTab('bug'); f.type('Broken'); f.tap('fb-send'); f.el.hidden = true;
  await f.reply('sent-without-replay');
  f.screen.open('m-settings'); expect(f.get('fb-status').textContent).toBe(t('feedback.sentNoReplay'));
  f.el.hidden = true; f.screen.open('m-settings'); expect(f.get('fb-form').hidden).toBe(false);
});
it('shows only the written text while the server takes no messages', async () => {
  const f = setup(); f.screen.open('m-settings'); f.type('Hi'); f.tap('fb-send'); f.close(); await f.reply('closed');
  expect([f.get('fb-form').hidden, f.get('fb-send').hidden, f.get('fb-status').textContent, f.get('fb-text').value]).toEqual([false, true, t('feedback.closed'), 'Hi']);
  expect(f.get('fb-text') as unknown).toHaveProperty('readOnly', true);   // to copy, not to go on writing
  for (const id of ['fb-rating', 'fb-sender', 'fb-guest', 'fb-attached', 'fb-hint']) expect(f.get(id).hidden, id).toBe(true);
});
it('shows no form while the server takes no messages and nothing is written', () => {
  const f = setup({ closed: true }); f.screen.open('m-step1');
  expect([f.get('fb-form').hidden, f.get('fb-send').hidden, f.get('fb-status').textContent]).toEqual([true, true, t('feedback.closed')]);
});
it('does not blame the connection when the server answered', async () => {
  const f = setup(); f.screen.open('m-step1'); f.type('Hi'); f.tap('fb-send'); await f.reply('refused');
  expect([f.get('fb-status').textContent, f.get('fb-text').value, f.get('fb-send').disabled]).toEqual([t('feedback.refused'), 'Hi', false]);
});
