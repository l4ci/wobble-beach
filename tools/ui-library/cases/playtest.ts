import { t, type TextKey } from '../../../src/i18n';
import type { PlaytestFeedback, PlaytestPorts } from '../../../src/ui/contracts/playtest';
import { cardRoot, screenSrc as src } from '../case-setup';
import { serviceModel } from '../net-fixture';
import type { FixtureContext, LibraryCase } from '../types';
import { decl } from './playtest.decl';
export { order } from './playtest.decl';

const key = (path: TextKey, params?: Record<string, string | number>) => () => t(path, params);
const NOTE = 'View fixture: no match starts and no vote leaves the page.';
const service = (fixture: FixtureContext) => serviceModel(fixture, { account: 'signed-in', profile: true, board: {} });
const ports = (fixture: FixtureContext): PlaytestPorts => ({
  load: () => Promise.resolve(),
  startBot: level => fixture.emit({ name: 'playtest.bot', value: String(level) }),
});
let show: ((state: string) => void) | null = null;
const act = (state: string) => (): void => { if (!show) throw new Error('No playtest fixture is mounted'); show(state); };

const entryCase: LibraryCase = {
  ...decl('mode-select-playtest'), title: 'Mode select · Playtest entry', group: 'Screens', owners: ['m-sub'],
  description: `The entry to the playtest of new moves (#2982), present only while a playtest runs. A tap opens its card (emits playtest.open). ${NOTE}`,
  sources: [src('mode-select.ts', 'mountModeSelect', '#playtest-strip')], obligations: ['The way through the card to a match is covered by tests/visual/playtest.spec.ts.'], capabilities: 'Real mode-select factory.',
  expectations: [
    { state: 'running', selector: '#playtest-strip:not([hidden]) strong', text: key('menu.mode.playtest'), act: act('running') },
    { state: 'off', selector: '#m-sub .modebtn[data-mode="bot"] .mode-name', text: key('menu.mode.bot'), absent: '#playtest-strip:not([hidden])', act: act('off') },
  ],
  mount: async fixture => {
    const [{ mountModeSelect }, svc] = await Promise.all([import('../../../src/ui/screens/mode-select'), service(fixture)]);
    const root = document.getElementById('menu')!;
    svc.ctx.actions.openPlaytest = () => fixture.emit({ name: 'playtest.open' });
    svc.ctx.playtest = ports(fixture);
    const modes = mountModeSelect(root, svc.ctx);
    svc.ctx.router.register(modes.def, modes.el); svc.ctx.router.show('m-sub'); modes.render();
    show = state => { modes.el.querySelector<HTMLElement>('#playtest-strip')!.hidden = state === 'off'; };
  },
};

const cardCase: LibraryCase = {
  ...decl('playtest-card'), title: 'Playtest · Card', group: 'Screens', owners: ['m-playtest'],
  description: `The three moves under test with their controls for keyboard, touch and gamepad, and the ways to a match (#2982). Online and the votes show only while the server offers them. ${NOTE}`,
  sources: [src('playtest.ts', 'mountPlaytest', '#m-playtest')], obligations: ['Back and a started match are covered by tests/visual/playtest.spec.ts.'], capabilities: 'Real screen factory; controlled playtest port.',
  expectations: [
    { state: 'bot-only', selector: '#pt-crouch h2', text: key('playtest.crouch'), absent: '#pt-quick:not([hidden])', act: act('bot-only') },
    { state: 'bot-only', selector: '#pt-bot', text: key('playtest.bot'), absent: '#pt-rate:not([hidden])' },
    { state: 'all-ways', selector: '#pt-friend:not([hidden])', text: key('playtest.friend'), act: act('all-ways') },
    { state: 'all-ways', selector: '#pt-rate:not([hidden])', text: key('playtest.rate') },
  ],
  mount: async fixture => {
    const [{ mountPlaytest }, svc] = await Promise.all([import('../../../src/ui/screens/playtest'), service(fixture)]);
    svc.ctx.playtest = {
      ...ports(fixture),
      online: { quick: () => fixture.emit({ name: 'playtest.quick' }), friend: () => fixture.emit({ name: 'playtest.friend' }) },
      feedback: { last: () => ({ votes: {}, comment: '' }), send: () => Promise.resolve(), due: () => false, holds: () => false, finished: () => {}, refresh: () => Promise.resolve(), offers: () => 'vote' as const, playsOnline: () => true },
    };
    const handle = mountPlaytest(cardRoot(), svc.ctx);
    svc.ctx.router.register(handle.def, handle.el); handle.open();
    show = state => { for (const id of ['pt-quick', 'pt-friend', 'pt-rate']) document.getElementById(id)!.hidden = state === 'bot-only'; };
    show('bot-only');
  },
};

const questionCase: LibraryCase = {
  ...decl('playtest-question'), title: 'Playtest · Question about the moves', group: 'Screens', owners: ['m-playtest'],
  description: `A thumb per move and a short comment, all optional (#2982). It comes up after some playtest matches and from "Rate the moves" on the card. ${NOTE}`,
  sources: [{ file: 'src/ui/components/playtest-question.ts', symbol: 'mountPlaytestQuestion', selector: '.pq' }], obligations: ['When it comes up is checked by the unit tests of the playtest app module.'], capabilities: 'Real component; controlled feedback port.',
  expectations: [
    { state: 'empty', selector: '#pq-send:disabled', text: key('playtest.send'), act: act('empty') },
    { state: 'answered', selector: '#pq-send:not(:disabled)', text: key('playtest.send'), act: act('answered') },
    { state: 'sent', selector: '.pq-thanks:not([hidden])', text: key('playtest.thanksText'), act: act('sent') },
    { state: 'failed', selector: '.pq-error:not([hidden])', text: key('playtest.failed'), act: act('failed') },
  ],
  mount: async () => {
    const { mountPlaytestQuestion } = await import('../../../src/ui/components/playtest-question');
    let last: PlaytestFeedback = { votes: {}, comment: '' }, fails = false;
    const question = mountPlaytestQuestion(document.body, { last: () => last, send: () => fails ? Promise.reject(new Error('fixture')) : Promise.resolve(), due: () => false, holds: () => false, finished: () => {}, refresh: () => Promise.resolve(), offers: () => 'vote' as const, playsOnline: () => true });
    show = state => {
      document.querySelector<HTMLButtonElement>('#pq-ok:not([hidden]),#pq-later:not([hidden])')?.click();
      last = state === 'empty' ? { votes: {}, comment: '' } : { votes: { crouch: 'up', dive: 'down' }, comment: '' }; fails = state === 'failed';
      question.open();
      if (state === 'sent' || state === 'failed') document.getElementById('pq-send')!.click();
    };
    show('empty');
  },
};
export const catalogCases: LibraryCase[] = [entryCase, cardCase, questionCase];
