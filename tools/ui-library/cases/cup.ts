import type { WatchLook } from '@wobble/shared/protocol';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { t, type TextKey } from '../../../src/i18n';
import { treeOf } from '../../../src/app/online-tournament';
import type { CupList, CupMatch, CupPlayer, CupRoom, CupUi, CupView } from '../../../src/ui/contracts/online-tournament';
import type { TourInviteFriend, TourInvitesUi, TourOfferView } from '../../../src/ui/contracts/tour-invites';
import { onlineReturnTexts } from '../../../src/ui/components/online-return-texts';
import type { OnlineReturnState } from '../../../src/ui/contracts/open-match';
import { click, until } from '../acts';
import { cardRoot, screenSrc as src } from '../case-setup';
import { specimen } from '../scaffold';
import { serviceModel } from '../net-fixture';
import type { FixtureContext, LibraryCase, StateExpectation } from '../types';
import { decl } from './cup.decl';
export { order } from './cup.decl';

const key = (path: TextKey, params?: Record<string, string | number>) => () => t(path, params);
const NOTE = 'View fixture: a controlled port gives the room and the results, nothing is connected and no match is simulated.';

const look = (name: string, color: string, ...parts: string[]): WatchLook => ({ name, country: 'DE', color, ball: 'classic', skin: { id: 'bumps', parts } });
const LOOKS = [look('Marlin', 'Orange', 'crown'), look('Skipper', 'Blau'), look('Coral', 'Pink'), look('Ocean', 'Grün'), look('Sunny', 'Gelb'), look('Pebble', 'Lila'), look('Bartholomew Wave', 'Rot'), look('Dune', 'Türkis')];
const people = (n: number, me = 0): CupPlayer[] => LOOKS.slice(0, n).map((own, i) => ({ id: i + 1, look: own, guest: i === 2 || i === 6, on: true, host: i === 0, me: i === me }));
const SETTINGS: CupView['settings'] = { places: 8, rules: { custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 } };
const BASE: CupView = { phase: 'new', page: 'room', linked: false, reason: null, token: null, settings: SETTINGS, owner: null, players: [], tour: null, matches: [], playing: false, told: false, prize: null, watchable: true };
const room = (n: number, me = 0): CupView => { const players = people(n, me); return { ...BASE, phase: 'room', linked: true, token: 'FixtureRoomToken000000', players, owner: players[0]! }; };
/** The door asks. Alone in the room no question stands, so one of the state before is gone first. */
const askToLeave = (): void => { show(room(1)); show(room(5)); click('[data-act="ask"]'); };

const LEFT = 24_000;
/** What the screen reads, with the winner the tree is built from. */
type Told = CupMatch & { winner: number | null };
const WAIT: Told = { st: 'wait', ready: [false, false], until: 0, score: [0, 0], sets: [0, 0], winner: null, how: null, again: false };
const done = (winner: number, score: [number, number], how: CupMatch['how'] = 'played'): Told => ({ ...WAIT, st: 'done', winner, score, sets: score[0] > score[1] ? [1, 0] : [0, 1], how });
const ready = (mine = false, theirs = false, again = false): Told => ({ ...WAIT, st: 'ready', ready: [mine, theirs], until: LEFT, again });
const live = (score: [number, number], watch?: CupMatch['watch']): Told => ({ ...WAIT, st: 'live', score, ...(watch && { watch }) });
/** A tournament of eight with these results, in the order of the matches: four quarter-finals, two semi-finals, third place, final. */
function running(matches: Told[], me = 0, patch: Partial<CupView> = {}): CupView {
  const players = people(8, me), all = [...matches, ...Array.from({ length: 8 - matches.length }, () => WAIT)];
  const tour = treeOf(players, [0, 1, 2, 3, 4, 5, 6, 7], all as never);
  return { ...BASE, phase: 'running', linked: true, token: 'FixtureRoomToken000000', players, owner: players[0]!, tour, matches: all, ...patch };
}
const winners = (): number[] => { const tour = running([]).tour!; return tour.order.slice(0, 4).map(m => m.a as number); };
const quarters = (): Told[] => winners().map((w, i) => (i === 1 ? done(w, [0, 0], 'gone') : done(w, [15, 9 + i])));
/** Every match has been played; `last` changes the final. */
const all = (last: Partial<Told> = {}): CupView => {
  const [a, , c] = winners() as [number, number, number, number], matches = [...quarters(), done(a, [15, 12]), done(c, [15, 13]), done(winners()[1]!, [15, 8]), { ...done(a, [18, 16]), ...last }];
  return running(matches, 0, { phase: 'over' });
};

/** The own match after its page was closed: the card of the menu stands in the place of the box. */
const AWAY: OnlineReturnState = { opponent: 'Skipper', sets: [0, 0], score: [3, 5], cup: true, state: 'away', seconds: 42, counts: true };
let back: OnlineReturnState | null = null;
const OPEN: CupList = { state: 'ready', rooms: [], canOpen: true, profile: true, friendsSee: true };
let rooms: CupList = OPEN;
let show: (next: CupView) => void = () => { throw new Error('No tournament fixture is mounted'); };
/** The service changes and the screen has not drawn it yet. */
let behind: (next: CupView) => void = () => { throw new Error('No tournament fixture is mounted'); };

/** A controlled port: what the player asks for is emitted. The clock stands still, so a countdown keeps its number. */
async function mount(fixture: FixtureContext, view: CupView, invites?: TourInvitesUi, list = OPEN): Promise<void> {
  const [{ mountCup }, svc] = await Promise.all([import('../../../src/ui/screens/cup'), serviceModel(fixture, { profile: true })]);
  const emit = (name: string) => (value?: unknown): void => fixture.emit({ name: `cup.${name}`, value });
  let shown = view;
  rooms = list;
  const port: CupUi = {
    view: () => shown, now: () => 0, list: () => rooms, refresh: force => { if (force) emit('refresh')(); }, go: emit('go'), create: emit('create'), join: emit('join'), change: emit('change'), kick: emit('kick'), ban: emit('ban'), start: emit('start'),
    ready: emit('ready'), watch: emit('watch'),
    // Marked on the page as well: a state act drops its events, and a spec must see that no late answer left.
    leave: () => { document.body.dataset.cupLeft = ''; emit('leave')(); }, retry: emit('retry'), back: emit('back'), open: emit('open'),
  };
  svc.ctx.cup = port;
  if (invites) svc.ctx.invites = { ...invites, invite: emit('invite') };
  back = null;
  svc.ctx.openMatch = { view: () => null, now: () => 0, continue() {}, giveUp() {}, online: () => ({ view: () => back && { ...back, texts: onlineReturnTexts(back) }, go: emit('back-in-match'), dismiss: emit('give-match-up') }) };
  const handle = mountCup(cardRoot(), svc.ctx);
  behind = next => { shown = next; };
  show = next => { shown = next; handle.render(); };
  svc.ctx.router.register(handle.def, handle.el); handle.open();
  document.getElementById('menubtn')!.classList.add('hidden');
}
const cupCase = (id: string, title: string, description: string, view: () => CupView, expectations: StateExpectation[]): LibraryCase => ({
  ...decl(id), title: `Online tournament · ${title}`, group: 'Screens', description: `${description} ${NOTE}`, sources: [src('cup.ts', 'mountCup', '#m-cup')], owners: ['m-cup'],
  obligations: ['The connection, the return after a lost connection and a whole tournament of real matches are covered by unit, server and engine tests.'], capabilities: 'Real tournament screen factory; controlled tournament port.',
  expectations, mount: fixture => mount(fixture, view()),
});
const TITLE = '#m-title';

const friendOf = (i: number, state: TourInviteFriend['state'], invited = false): TourInviteFriend => {
  const { name, color, ball, skin } = LOOKS[i]!;
  return { publicId: `FixturePublicId${String(i).padStart(7, '0')}`, name, look: { skin: skin.id, parts: skin.parts, color, ball }, state, invited };
};
let asked: { friends: TourInviteFriend[]; problem: ReturnType<TourInvitesUi['problem']> } = { friends: [], problem: null };
const INVITES: TourInvitesUi = { canInvite: () => true, friends: () => asked.friends, problem: () => asked.problem, opened() {}, invite() {}, offer: () => null, accept() {}, decline() {} };
/** The open list with these friends. */
const list = (friends: TourInviteFriend[], problem: typeof asked.problem = null) => (): void => {
  asked = { friends, problem }; show(room(3));
  if (document.querySelector('#cup-foot [data-act="invite"]')) click('#cup-foot [data-act="invite"]');
};
const FRIENDS = [friendOf(1, 'online', true), friendOf(4, 'online'), friendOf(6, 'online'), friendOf(3, 'match')];
const inviteCase: LibraryCase = {
  ...cupCase('cup-invite', 'invite friends', 'The host opens the list from the room: friends who are online with Invite (emits cup.invite), grey once they were asked, friends in a match without a button. Everybody else gets the link. An error puts the button back and says why.', () => room(3), [
    { state: 'online', selector: TITLE, text: key('cup.invite'), act: async () => { list(FRIENDS)(); await until('.cup-friend .beach-figure > canvas[data-ready]'); } },
    { state: 'online', selector: '.cup-friend:nth-child(2) .btn.primary:enabled', text: key('cup.inviteGo') },
    { state: 'online', selector: '.cup-friend .beach-figure > canvas[data-ready]' },
    { state: 'online', selector: '.cup-hint', text: key('cup.inviteHint') },
    { state: 'online', selector: '#cup-foot [data-act="share"]', text: key('cup.share') },
    { state: 'online', selector: '#cup-foot [data-act="invited"]', text: key('screens.profile.done') },
    { state: 'invited', selector: '.cup-friend:nth-child(1) .btn:disabled', text: key('cup.invited'), act: list(FRIENDS) },
    { state: 'in-match', selector: '.cup-friend:nth-child(4) small', text: key('screens.friends.groupMatch'), absent: '.cup-friend:nth-child(4) button', act: list(FRIENDS) },
    { state: 'error', selector: '#cup-foot > p', text: () => t('screens.challenge.busy', { name: 'Sunny' }), act: list(FRIENDS, { name: 'Sunny', reason: 'busy' }) },
    { state: 'nobody', selector: '#cup-main > .cup-note', text: key('cup.inviteNone'), absent: '.cup-friends', act: list([]) },
    { state: 'room-button', selector: '#cup-foot [data-act="invite"]', text: key('cup.invite'), act: () => { list(FRIENDS)(); click('#cup-foot [data-act="invited"]'); } },
  ]),
  mount: fixture => { asked = { friends: FRIENDS, problem: null }; return mount(fixture, room(3), INVITES); },
};

let offer: TourOfferView | null = null, showOffer: (next: TourOfferView) => void = () => { throw new Error('No offer fixture is mounted'); };
const OFFER: TourOfferView = { name: 'Marlin', taken: 5, settings: SETTINGS };
const offerCase: LibraryCase = {
  ...decl('tour-offer'), title: 'Online tournament · invitation', group: 'Screens',
  description: `A friend is asked to join: who invites, the rules of the room and how many places are taken. Accept and Decline emit; Back and Escape decline. ${NOTE}`,
  sources: [{ file: 'src/ui/components/tour-offer.ts', symbol: 'mountTourOffer', selector: '#tour-offer' }], owners: ['#menu'],
  obligations: ['When an offer may show is covered by the unit tests of the service, the way over the server by server tests.'], capabilities: 'Canonical production component; controlled invitation port.',
  expectations: [
    { state: 'offer', selector: '#tour-offer:not([hidden]) #to-message', text: key('cup.offer', { name: 'Marlin' }), act: () => showOffer(OFFER) },
    { state: 'offer', selector: '#to-title', text: key('cup.title') },
    { state: 'offer', selector: '#to-places', text: key('cup.filled', { n: 5, m: 8 }) },
    { state: 'offer', selector: '#to-accept', text: key('screens.friends.accept'), focused: true },
    { state: 'offer', selector: '#to-decline', text: key('screens.friends.decline') },
    { state: 'offer-custom', selector: '#to-rules .pill:nth-child(6)', act: () => showOffer({ ...OFFER, settings: { places: 8, rules: { ...SETTINGS.rules, custom: { ...CUSTOM_DEFAULT, on: true, gravity: .7 } } } }) },
  ],
  async mount(fixture) {
    const { mountTourOffer } = await import('../../../src/ui/components/tour-offer');
    specimen(fixture.card, 'Invitation to a tournament');
    const answer = (name: string) => (): void => { fixture.emit({ name }); offer = null; };
    offer = OFFER;
    const { render } = mountTourOffer(document.getElementById('menu')!, { offer: () => offer, accept: answer('offer.accept'), decline: answer('offer.decline') });
    showOffer = next => { offer = next; render(); };
  },
};

const OTHERS: CupRoom[] = [
  { room: 'FixtureRoomA0000000000', look: LOOKS[1]!, friend: false, open: true, places: 4, taken: 3, rules: { ...SETTINGS.rules, turbo: true } },
  { room: 'FixtureRoomB0000000000', look: LOOKS[4]!, friend: true, open: false, places: 8, taken: 5, rules: SETTINGS.rules },
  { room: 'FixtureRoomC0000000000', look: LOOKS[6]!, friend: false, open: true, places: 16, taken: 7, rules: { ...SETTINGS.rules, custom: { ...CUSTOM_DEFAULT, on: true, points: 5, gravity: .7 } } },
  { room: 'FixtureRoomD0000000000', look: LOOKS[7]!, friend: false, open: true, places: 8, taken: 8, rules: { ...SETTINGS.rules, setsMode: 3 } },
];
const LIST: CupView = { ...BASE, page: 'list' };
const listed = (next: Partial<CupList>, view = LIST) => (): void => { rooms = { ...OPEN, ...next }; show(view); };
const listCase: LibraryCase = {
  ...cupCase('cup-list', 'list of rooms', 'Behind the Tournament tile: the rooms that wait for players, those of friends first, a full one last and without a button. Join emits cup.join, Create a tournament emits cup.go. A room this player holds stands on top with the way back to it. Without an answer of the server the button for a new room stays.', () => LIST, [
    { state: 'rooms', selector: TITLE, text: key('cup.list'), act: async () => { listed({ rooms: OTHERS })(); await until('.cup-room .beach-figure > canvas[data-ready]'); } },
    { state: 'rooms', selector: '.cup-room:nth-child(2) .cup-count b', text: key('cup.missing', { n: 1 }) },
    { state: 'rooms', selector: '.cup-room:nth-child(3) .cup-count small', text: key('cup.count', { n: 7, m: 16 }) },
    { state: 'rooms', selector: '.cup-room:nth-child(2) [data-room].primary', text: key('cup.join') },
    { state: 'rooms', selector: '#cup-foot [data-act="create"].primary', text: key('cup.create') },
    { state: 'friend', selector: '.cup-room:nth-child(1) .cup-who b', text: key('cup.of', { name: 'Sunny' }), act: listed({ rooms: OTHERS }) },
    { state: 'friend', selector: '.cup-room:nth-child(1) .cup-who small', text: () => `${t('menu.setup.speedNormal')} · ${t('menu.setup.oneSet')} · ${t('cup.friends')}` },
    { state: 'full', selector: '.cup-room:nth-child(4) .cup-count b', text: key('cup.taken'), absent: '.cup-room:nth-child(4) button', act: listed({ rooms: OTHERS }) },
    { state: 'own-room', selector: '.cup-room:nth-child(1) .cup-who b', text: key('cup.mine'), act: listed({ rooms: OTHERS }, { ...room(5), page: 'list' }) },
    { state: 'own-room', selector: '.cup-room:nth-child(1) [data-room]:not(.primary)', text: key('screens.common.back') },
    { state: 'empty', selector: '#cup-main .empty-title', text: key('cup.none'), absent: '.cup-rooms', act: async () => { listed({})(); await until('.empty-scene .beach-figure > canvas[data-ready]'); } },
    { state: 'empty', selector: '#cup-main .cup-none', text: key('cup.noneText') },
    { state: 'loading', selector: '#cup-main .cup-note', text: key('cup.connecting'), act: listed({ state: 'loading' }) },
    { state: 'error', selector: '#cup-main .cup-note', text: key('cup.offline'), act: listed({ state: 'failed', canOpen: false }) },
    { state: 'error', selector: '#cup-foot [data-act="reload"]', text: key('cup.rejoin') },
    { state: 'stale', selector: '#cup-foot > p', text: key('cup.offline'), act: listed({ state: 'failed', rooms: OTHERS }) },
    { state: 'refused', selector: '#cup-foot > p', text: key('cup.full'), act: listed({ rooms: OTHERS }, { ...room(5), page: 'list', reason: 'full' }) },
    { state: 'refused', selector: '.cup-room:nth-child(1) .cup-who b', text: key('cup.mine') },
    { state: 'error', selector: '#cup-foot [data-act="create"]:enabled', text: key('cup.create') },
  ]),
  mount: fixture => mount(fixture, LIST, undefined, { ...OPEN, rooms: OTHERS }),
};

/** Canonical group export consumed by manifest discovery. */
export const catalogCases: LibraryCase[] = [
  listCase,
  cupCase('cup-new', 'new room', 'The form behind Create a tournament: private or public, places, about how long it takes, and the rules. Open the room emits cup.create. A tournament of 16 plays one set. A guest does not see the choice of a public room.', () => ({ ...BASE, page: 'form' }), [
    { state: 'form', selector: TITLE, text: key('cup.create') },
    { state: 'form', selector: '#cup-length', text: key('cup.length', { n: 8, min: 20 }) },
    { state: 'form', selector: '#cup-foot [data-act="open"].primary', text: key('cup.openRoom') },
    { state: 'form', selector: '#cup-open [aria-pressed="true"]', text: key('cup.private') },
    { state: 'form', selector: '#cup-open-note:not([hidden])', text: key('cup.privateNote') },
    { state: 'not-known', selector: '#cup-open-note[hidden]', act: () => { rooms = { ...OPEN, profile: null, friendsSee: null }; show({ ...BASE, page: 'form' }); } },
    { state: 'link-only', selector: '#cup-open-note', text: key('cup.linkNote'), act: () => { rooms = { ...OPEN, friendsSee: false }; show({ ...BASE, page: 'form' }); } },
    { state: 'no-profile', selector: '#cup-open-note', text: key('cup.needsProfile'), absent: '#cup-open > :nth-child(2)', act: () => { rooms = { ...OPEN, canOpen: false, profile: false, friendsSee: null }; show({ ...BASE, page: 'form' }); } },
    { state: 'public', selector: '#cup-open [aria-pressed="true"]', text: key('cup.public'), act: async () => { rooms = OPEN; show({ ...BASE, page: 'form' }); await click('#cup-open > :nth-child(2)'); } },
    { state: 'public', selector: '#cup-open-note', text: key('cup.publicNote') },
    { state: 'not-known-public', selector: '#cup-open-note:not([hidden])', text: key('cup.publicNote'), act: async () => { rooms = { ...OPEN, profile: null, friendsSee: null }; show({ ...BASE, page: 'form' }); await click('#cup-open > :nth-child(2)'); } },
    { state: 'guest-form', selector: '#cup-access[hidden]', act: () => { rooms = { ...OPEN, canOpen: false, profile: null, friendsSee: null }; show({ ...BASE, page: 'form' }); } },
    { state: 'full-size', selector: '#cup-length', text: key('cup.length', { n: 16, min: 30 }), act: () => click('#cup-places > :nth-child(3)') },
    { state: 'custom', selector: '#cup-custom:not([hidden])', act: () => click('#cup-rules > :nth-child(2)') },
  ]),
  cupCase('cup-room-host', 'room of the host', 'The host sees every place, changes the rules, shares the link and starts with the players who are there. A tap on a player shows Remove and Ban (emit cup.kick and cup.ban).', () => room(5), [
    { state: 'room', selector: TITLE, text: key('cup.mine') },
    { state: 'room', selector: '.cup-head b', text: key('cup.filled', { n: 5, m: 8 }) },
    { state: 'room', selector: '#cup-top > .cup-watch', text: key('cup.watchNote') },
    { state: 'room', selector: '.cup-grid > .cup-place.free:nth-child(8)' },
    { state: 'room', selector: '.cup-place .beach-figure > canvas[data-ready]' },
    { state: 'start-early', selector: '#cup-foot [data-act="start"].primary:enabled', text: key('cup.start', { n: 5 }) },
    { state: 'picked', selector: '.cup-pick:not([hidden]) b', text: 'Skipper', act: () => click('[data-player="2"]') },
    { state: 'picked', selector: '.cup-pick [data-act="ban"].danger', text: key('cup.ban') },
    { state: 'away', selector: '[data-player="4"] > .cup-badge', text: key('cup.away'), act: () => { const v = room(5); show({ ...v, players: v.players.map(p => (p.id === 4 ? { ...p, on: false } : p)) }); } },
    { state: 'too-few', selector: '#cup-foot [data-act="start"]:disabled', text: key('cup.start', { n: 2 }), act: () => show(room(2)) },
    { state: 'too-few', selector: '#cup-main > .cup-note', text: key('cup.needMore') },
    { state: 'reconnecting', selector: '#cup-link:not([hidden])', text: key('cup.reconnect'), act: () => show({ ...room(5), linked: false }) },
    { state: 'public-room', selector: '.cup-head .pill', text: key('cup.public'), act: () => { const v = room(5); show({ ...v, settings: { ...v.settings, open: true } }); } },
    { state: 'leave-asked', selector: '#cup-foot [data-act="leave"].danger-fill', text: key('cup.leave'), act: () => askToLeave() },
    // The host starts while a guest reads "Really leave?": the question ends, and "Give up" is asked anew.
    { state: 'leave-asked-started', selector: '#cup-foot [data-act="ask"].danger', text: key('cup.giveUp'), absent: '#cup-foot .danger-fill', act: () => { askToLeave(); show(running([])); } },
    // The same, with the answer tapped before the screen drew the start.
    { state: 'leave-answered-late', selector: '#cup-foot [data-act="ask"].danger', text: key('cup.giveUp'), absent: '#cup-foot .danger-fill', act: () => { askToLeave(); behind(running([])); click('[data-act="leave"]'); } },
    { state: 'editing', selector: '#cup-foot [data-act="save"].primary', text: key('cup.save'), act: () => { show(room(5)); click('[data-act="change"]'); } },
  ]),
  cupCase('cup-room-guest', 'room of a player', 'The same room without the tools of the host: it says who starts the tournament.', () => room(6, 3), [
    { state: 'guest', selector: '#cup-top > .cup-watch', text: key('cup.watchNote') },
    { state: 'guest', selector: TITLE, text: key('cup.of', { name: 'Marlin' }) },
    { state: 'guest', selector: '#cup-main > .cup-note', text: key('cup.waitHost', { name: 'Marlin' }), absent: '#m-cup :is([data-act="start"],[data-act="change"],[data-player])' },
    { state: 'guest', selector: '#cup-foot [data-act="ask"][data-foot-icon="exit"]', text: key('cup.leave') },
    { state: 'no-watching', selector: '.cup-grid', absent: '.cup-watch', act: () => show({ ...room(6, 3), watchable: false }) },
  ]),
  inviteCase,
  offerCase,
  cupCase('cup-run-ready', 'next match', 'The own next match on top with both players and the time that is left, the bracket below with the running matches. Ready emits cup.ready. After a lost connection of the opponent the box turns red and says what happens then.', () => running([ready(), live([4, 2]), done(winners()[2]!, [15, 11])]), [
    { state: 'ready', selector: '.cup-turn h3', text: () => t('cup.next', { round: t('tour.round.quarter') }) },
    { state: 'ready', selector: '.cup-turn .cup-time', text: '0:24' },
    { state: 'ready', selector: '.bracket .match.next' },
    { state: 'ready', selector: '.bracket .cup-live' },
    { state: 'ready', selector: '#cup-foot [data-act="ready"].primary:enabled', text: key('cup.ready') },
    { state: 'pressed', selector: '.cup-face small.ready', text: key('cup.ready'), absent: '#cup-foot [data-act="ready"]', act: () => show(running([ready(true), live([4, 2])])) },
    { state: 'again', selector: '.cup-turn > p', text: key('cup.again'), act: () => show(running([ready(false, false, true)])) },
    { state: 'opponent-gone', selector: '.cup-turn.gone .cup-face.lost small.lost', text: key('cup.lost'), act: () => { const v = running([ready(true)]), other = v.tour!.order[0]!.b; show({ ...v, players: v.players.map((p, i) => (i === other ? { ...p, on: false } : p)) }); } },
    { state: 'starting', selector: '.cup-turn h3', text: key('cup.starting'), act: () => show(running([live([0, 0])], 0, { playing: true })) },
    { state: 'told', selector: '.cup-turn h3', text: key('cup.told'), act: () => show(running([live([15, 9])], 0, { told: true })) },
    { state: 'stranded', selector: '.cup-turn h3', text: key('cup.cannot'), act: () => show(running([live([3, 5])])) },
    { state: 'way-back', selector: '#cup-return [data-om-continue].primary:enabled', text: key('screens.return.back'), act: () => { back = AWAY; show(running([live([3, 5])])); } },
    { state: 'way-back', selector: '#cup-top[hidden]' },
    { state: 'give-up', selector: '#cup-foot [data-act="leave"].danger-fill', text: key('cup.giveUpGo'), act: () => { back = null; show(running([ready()])); click('[data-act="ask"]'); } },
  ]),
  cupCase('cup-run-wait', 'between matches', 'After a win the box names the match that decides the next opponent, with its score. After a loss the player can follow the bracket and leave for the menu.', () => running([...quarters().slice(0, 1), live([9, 11])]), [
    { state: 'wait', selector: '.cup-turn h3', text: () => t('cup.wait', { round: t('tour.round.semi') }) },
    { state: 'wait', selector: '.cup-turn p', text: () => `${t('cup.waitText', { n: 2 })} ${t('cup.waitScore', { score: '9:11' })}` },
    { state: 'out', selector: '.cup-turn h3', text: key('cup.out'), act: () => { const v = running(quarters()), loser = v.tour!.order[0]!.b as number; show(running(quarters(), loser)); } },
    { state: 'out', selector: '#cup-foot [data-act="menu"]', text: key('cup.menu') },
  ]),
  cupCase('cup-run-watch', 'watch the others', 'A player who waits, or who is out, watches the running matches of the others (#2895): Watch emits cup.watch with the match. A match whose host lets nobody watch has its score and no button. A match without a free place says Full. The button is gone once the result is in. When the own next match is known, the bracket comes back by itself with the box that asks for Ready, and offers nothing to watch until the player has pressed it.', () => running([done(winners()[0]!, [15, 9]), live([9, 11], 'open'), live([4, 2], 'open'), live([0, 3])]), [
    { state: 'running', selector: '.bracket [data-watch="1"]:enabled', text: key('watch.open') },
    { state: 'running', selector: '.bracket [data-watch="2"]:enabled', text: key('watch.open'), absent: '[data-watch="3"]' },
    { state: 'none', selector: '.bracket .cup-live', absent: '[data-watch="1"]', act: () => show(running([done(winners()[0]!, [15, 9]), live([9, 11]), live([4, 2], 'open')])) },
    { state: 'none', selector: '.bracket [data-watch="2"]:enabled', text: key('watch.open') },
    { state: 'full', selector: '.bracket [data-watch="1"]:disabled', text: key('watch.full'), act: () => show(running([done(winners()[0]!, [15, 9]), live([9, 11], 'full'), live([4, 2], 'open')])) },
    { state: 'ended', selector: '.bracket .match.done .match-score', absent: '[data-watch]', act: () => show(running([...quarters().slice(0, 1), done(winners()[1]!, [11, 15]), done(winners()[2]!, [15, 6])])) },
    { state: 'own-match', selector: '#cup-foot [data-act="ready"].primary:enabled', text: key('cup.ready'), act: () => show(running([...quarters().slice(0, 2), live([4, 2]), live([0, 3]), ready()])) },
    { state: 'own-match', selector: '.bracket .cup-live', absent: '[data-watch]' },
    { state: 'own-ready', selector: '.bracket [data-watch="2"]:enabled', text: key('watch.open'), absent: '#cup-foot [data-act="ready"]', act: () => show(running([...quarters().slice(0, 2), live([4, 2], 'open'), live([0, 3], 'open'), ready(true)])) },
  ]),
  cupCase('cup-end', 'end', 'The winner in the ribbon, the podium, the numbers of every player and the whole bracket. New tournament opens the form again.', all, [
    { state: 'podium', selector: TITLE, text: key('cup.wins', { name: 'Marlin' }) },
    { state: 'podium', selector: '#cup-podium canvas' },
    { state: 'podium', selector: '#m-cup .stats tr:nth-child(2) td', text: 'Marlin' },
    { state: 'podium', selector: '#cup-foot [data-act="new"].primary', text: key('cup.new') },
    { state: 'prize', selector: '#cup-prize .pill', text: key('cup.prize', { n: 60 }), act: () => { show({ ...all(), prize: 60 }); } },
    { state: 'no-winner', selector: TITLE, text: key('cup.over'), act: () => { show(all({ winner: null, how: 'gone' })); } },
  ]),
  cupCase('cup-ended', 'not in the room', 'While the way into a room is open, and why it closed. A player who was removed may try again (emits cup.retry); after a ban, a start or a closed room the button leads to an own tournament.', () => ({ ...BASE, phase: 'connecting' }), [
    { state: 'connecting', selector: '#cup-main [role="status"]', text: key('cup.connecting') },
    { state: 'kicked', selector: '.cup-ended p', text: key('cup.kicked'), act: () => show({ ...BASE, phase: 'ended', reason: 'kicked', token: 'FixtureRoomToken000000' }) },
    { state: 'kicked', selector: '#cup-foot [data-act="retry"].primary', text: key('cup.rejoin') },
    { state: 'banned', selector: '.cup-ended p', text: key('cup.banned'), absent: '[data-act="retry"]', act: () => show({ ...BASE, phase: 'ended', reason: 'banned' }) },
    { state: 'offline', selector: '.cup-ended p', text: key('cup.offline'), act: () => show({ ...BASE, phase: 'ended', reason: 'offline' }) },
  ]),
];
