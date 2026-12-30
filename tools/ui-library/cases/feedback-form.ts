import { replayFixture } from '../../../tests/support/replay-fixture';
import { getLang, t, type TextKey } from '../../../src/i18n';
import type { FeedbackOutcome, FeedbackUi } from '../../../src/ui/contracts/feedback';
import { cardRoot, mountHomeMenu, PORTS_NOTE, screenSrc as src } from '../case-setup';
import { screenModel } from '../screen-fixture';
import { click, wait } from '../acts';
import type { LibraryCase } from '../types';
import { decl } from './feedback-form.decl';
export { order } from './feedback-form.decl';

const key = (path: TextKey) => () => t(path);
let show: ((state: string) => Promise<void>) | null = null;
const act = (state: string) => (): Promise<void> => { if (!show) throw new Error('No feedback form is mounted'); return show(state); };
const OUTCOMES: Partial<Record<string, FeedbackOutcome>> = { sent: 'sent', 'sent-without-replay': 'sent-without-replay', failed: 'failed', refused: 'refused', 'too-many': 'too-many', 'signed-out': 'signed-out' };

const formCase: LibraryCase = {
  ...decl('feedback-form'), title: 'Feedback and bug reports', group: 'Screens', owners: ['m-feedback'],
  description: `Rating, feedback text and bug report (#3096) with the sender, the data that goes with a report and every outcome of a try. ${PORTS_NOTE}`,
  sources: [src('feedback.ts', 'mountFeedback', '#m-feedback')], obligations: ['The requests are covered by tests/unit/app/feedback-service.test.ts.'], capabilities: 'Real screen factory; a controlled port answers.',
  expectations: [
    { state: 'empty', selector: '#fb-send:disabled', text: key('feedback.send'), act: act('empty') },
    { state: 'rated', selector: '#fb-rate-4[aria-pressed=true]', text: key('feedback.rate.4'), act: act('rated') },
    { state: 'as-account', selector: '#c-fb-as [aria-pressed=true]', text: () => 'Sunny', act: act('as-account') },
    { state: 'guest', selector: '#fb-guest:not([hidden])', text: key('feedback.noAccount'), absent: '#fb-sender:not([hidden])', act: act('guest') },
    { state: 'bug', selector: '#fb-attached:not([hidden]) #fb-from', text: key('feedback.home'), act: act('bug') },
    { state: 'bug-no-match', selector: '#fb-match', text: key('feedback.noMatch'), act: act('bug-no-match') },
    { state: 'sending', selector: '#fb-send[aria-disabled=true]', text: key('feedback.sending'), act: act('sending') },
    { state: 'sent', selector: '#fb-status', text: key('feedback.sent'), absent: '#fb-form:not([hidden])', act: act('sent') },
    { state: 'sent-without-replay', selector: '#fb-status', text: key('feedback.sentNoReplay'), act: act('sent-without-replay') },
    { state: 'failed', selector: '#fb-status', text: key('feedback.failed'), act: act('failed') },
    { state: 'too-many', selector: '#fb-status', text: key('feedback.tooMany'), act: act('too-many') },
    { state: 'signed-out', selector: '#fb-status', text: key('feedback.signedOut'), act: act('signed-out') },
    { state: 'closed', selector: '#fb-status', text: key('feedback.closed'), absent: '#fb-form:not([hidden])', act: act('closed') },
    { state: 'refused', selector: '#fb-status', text: key('feedback.refused'), act: act('refused') },
    { state: 'closed-with-text', selector: '#fb-form:not([hidden]) #fb-text-ask', text: key('feedback.textAsk'), absent: '#fb-send:not([hidden])', act: act('closed-with-text') },
  ],
  mount: async fixture => {
    const { mountFeedback } = await import('../../../src/ui/screens/feedback');
    show = async state => {
      const bug = state.startsWith('bug') || state === 'sent-without-replay', guest = state === 'guest' || state === 'bug-no-match';
      let account = guest ? null : { id: 'demo', name: 'Sunny' };
      const port: FeedbackUi = {
        closed: () => state.startsWith('closed'), check: () => Promise.resolve(), account: () => account,
        attachment: from => ({ tech: { version: '0.39.0', browser: 'Samsung Internet 29, Android 16', device: 'phone', screen: '393x852', lang: getLang(), from }, match: guest ? null : { ...replayFixture(60).doc, names: ['Sunny', 'Mia'], createdAt: Date.UTC(2026, 11, 28, 10, 15) } }),
        send: draft => {
          fixture.emit({ name: 'feedback.send', value: { kind: draft.kind, account: draft.account } });
          const outcome = OUTCOMES[state];
          if (outcome === 'signed-out') account = null;
          return outcome ? Promise.resolve(outcome) : new Promise(() => {});
        },
      };
      document.getElementById('m-feedback')?.remove();
      const card: { el?: HTMLElement } = {};
      const screen = mountFeedback(cardRoot(), { router: { show: () => { card.el!.hidden = false; } }, home: { to: id => { fixture.emit({ name: 'home', value: id }); } } }, port);
      card.el = screen.el;
      screen.open('m-step1');
      const $ = <E extends HTMLElement = HTMLElement>(s: string): E => screen.el.querySelector<E>(s)!;
      if (bug) $('#fb-tab-bug').click();
      if (state === 'as-account' || state === 'signed-out') $('#c-fb-as button:last-child').click();
      if (['empty', 'guest', 'bug', 'bug-no-match', 'closed'].includes(state)) return;
      if (!bug) $('#fb-rate-4').click();
      $<HTMLTextAreaElement>('#fb-text').value = t(bug ? 'feedback.bugAsk' : 'feedback.textAsk');
      $('#fb-text').dispatchEvent(new Event('input'));
      if (state === 'sending' || state in OUTCOMES) { $('#fb-send').click(); await wait(20); }
    };
    await show('empty');
  },
};
let ask = (): void => {};
/** The card over the real home screen, with the event and Again below it. */
const askCase: LibraryCase = {
  ...decl('home-rating-ask'), title: 'Home · question for a rating', group: 'Screens', owners: ['m-step1'],
  description: `After a finished match the game asks for a rating by itself (#3096): at first after 10 matches on 2 days, then after 120 days at the earliest. A face opens the form with that rating. PLAY, the event and Again stay free. ${PORTS_NOTE}`,
  sources: [{ file: 'src/ui/components/rating-ask.ts', symbol: 'mountRatingAsk', selector: '.ra-card' }, src('main-menu.ts', 'mountMainMenu', '#m-step1 .home-quick')],
  obligations: ['When the card comes is covered by tests/unit/app/rating-ask.test.ts.'], capabilities: 'Real home screen and card; the answers are emitted.',
  expectations: [
    { state: 'asked', selector: '.ra-card[role=group] #ra-ask', text: key('feedback.ask') },
    { state: 'asked', selector: '#ra-later', text: key('feedback.notNow') },
    { state: 'rated', selector: '#m-playbig', focused: true, absent: '.ra-card', act: () => { ask(); document.getElementById('ra-rate-4')!.focus(); click('#ra-rate-4'); } },
    { state: 'not-now', selector: '#m-playbig', focused: true, absent: '.ra-card', act: () => { ask(); document.getElementById('ra-later')!.focus(); click('#ra-later'); } },
  ],
  mount: async fixture => {
    const { mountRatingAsk } = await import('../../../src/ui/components/rating-ask');
    const model = await screenModel(fixture, { profile: true, weeklyEvent: true, playHistory: { lastPlayedMode: 'bot', playCounts: { bot: 12, online: 0, '2p': 0, tournament: 0, bots: 0, event: 0, career: 0 } } });
    const home = mountHomeMenu(model.ctx);
    model.ctx.router.show('m-step1'); home.render();
    document.getElementById('menubtn')!.classList.add('hidden');   // as in the game: no match to return to
    let card: { remove(): void } | null = null;
    ask = () => {
      card?.remove();
      card = mountRatingAsk(home.el, { rate: rating => { card?.remove(); fixture.emit({ name: 'feedback.open', value: rating }); }, later: () => { card?.remove(); fixture.emit({ name: 'feedback.notNow' }); } });
    };
    ask();
  },
};
export const catalogCases: LibraryCase[] = [formCase, askCase];
