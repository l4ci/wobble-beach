import type { FriendsReply } from '@wobble/shared/protocol';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { MOVES_STANDARD } from '../../../src/config/moves';
import { UNRATED, TEAM_ROOM } from '../../../src/config/match-policy';
import { onlineTeam } from '../../../src/config/team';
import { TEAM_VERSION } from '../../../src/sim/tower-port';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '../../../src/config/net';
import type { ChallengesUi, ChallengeView } from '../../../src/ui/contracts/challenges';
import type { FriendsView } from '../../../src/ui/contracts/friends';
import type { LibraryCase, Mutable } from '../types';
import { decl } from './room-friends.decl';
import { cardRoot } from '../case-setup';
import { serviceModel } from '../net-fixture';
import { until } from '../acts';
import { t } from '../../../src/i18n';

const friend = (name: string, n: number, color: string, offlineInvite = false) => ({
  publicId: `${name}PublicId`.padEnd(22, String(n)), name, country: 'DE', level: 3 + n, offlineInvite, score: { won: n, lost: 1 },
  look: { skin: 'bumps', parts: ['cowboyhat'], color, ball: 'ball:swirl' },
});
const MIA = friend('Mia', 1, 'Rot'), SUNNY = friend('Sunny', 2, 'Gelb'), BEN = friend('Ben', 3, 'Blau'), ZOE = friend('Zoe', 4, 'Grün', true), KAI = friend('Maximiliane Sonnenschein', 5, 'Blau');
const REPLY = { friends: [BEN, KAI, MIA, SUNNY, ZOE], incoming: [], outgoing: [], allowRequests: true } as unknown as FriendsReply;
const PRESENCE = { [MIA.publicId]: 'online', [SUNNY.publicId]: 'online', [BEN.publicId]: 'match' } as const;
const CODE = ROOM_CODE_ALPHABET.slice(0, ROOM_CODE_LENGTH);

interface Setup { team?: boolean; reply?: FriendsReply | null; status?: FriendsView['status']; guest?: boolean; teams?: boolean; view?: ChallengeView }

let show: ((setup: Setup) => Promise<void>) | null = null;
const state = (setup: Setup = {}) => async (): Promise<void> => { await show!(setup); };
const answer = (which: ChallengeView['state']): ChallengeView => ({ state: which, name: 'Mia', seconds: 20, invited: MIA.publicId });

const roomFriends: LibraryCase = {
  ...decl('room-friends'), title: 'Waiting room · invite a friend', group: 'Screens', owners: ['m-online-status'],
  description: 'The friends in a room that waits for its second player (#3248): who is there first with Invite, an open invitation with Withdraw, a declined one, a friend who gets a message, a server without 2v2 invitations, no friends yet and a guest.',
  sources: [{ file: 'src/ui/components/room-friends.ts', symbol: 'mountRoomFriends', selector: '#os-friends' }, { file: 'src/ui/screens/online-status.ts', symbol: 'mountOnlineStatus', selector: '#m-online-status' }],
  obligations: ['The invitation itself is covered by tests/unit/app/challenges.test.ts.'], capabilities: 'Real status board with the real list; Invite and Withdraw emit their port calls.',
  expectations: [
    { state: 'several', selector: '#os-friends .fr-row:first-child [data-act="invite"].primary', act: state() },
    { state: 'several', selector: '#os-team .tm-court' },
    { state: 'duel-room', selector: '#os-friends .fr-row', absent: '#os-team:not([hidden])', act: state({ team: false }) },
    { state: 'none', selector: '#os-friends .empty-state #rf-find', act: state({ reply: { ...REPLY, friends: [] } }) },
    { state: 'guest', selector: '#os-friends .empty-state #rf-signin', act: state({ guest: true }) },
    { state: 'invited', selector: '#os-friends [data-act="withdraw"]', act: state({ view: answer('waiting') }) },
    { state: 'declined', selector: '#os-friends .fr-status', text: () => t('screens.challenge.declined', { name: 'Mia' }), act: state({ view: answer('declined') }) },
    { state: 'offline', selector: '#os-friends .fr-row .lb-who small', text: () => t('screens.roomFriends.offlineInvite'), act: state({ reply: { ...REPLY, friends: [ZOE] } as unknown as FriendsReply }) },
    { state: 'old-game', selector: '#os-friends [data-act="invite"]:not(:disabled)', act: state({ teams: false }) },
    { state: 'loading', selector: '#os-friends .fr-status', act: state({ reply: null, status: 'loading' }) },
    { state: 'failed', selector: '#os-friends #rf-retry', act: state({ reply: null, status: 'error' }) },
  ],
  mount: async fixture => {
    const [{ mountOnlineStatus }, svc] = await Promise.all([import('../../../src/ui/screens/online-status'), serviceModel(fixture, { account: 'signed-in' })]);
    let setup: Setup = {};
    const idle: ChallengeView = { state: 'idle', name: '', seconds: 0 };
    const view = (): FriendsView => ({ status: setup.status ?? 'ready', reply: setup.reply === undefined ? REPLY : setup.reply, pending: [], presence: PRESENCE });
    const emit = (name: string, value?: unknown): void => fixture.emit({ name, value });
    const challenges: ChallengesUi = {
      view: () => setup.view ?? idle, canChallenge: id => !(setup.view && setup.view.state === 'waiting') && (PRESENCE[id] === 'online' || id === ZOE.publicId),
      canTeam: () => setup.teams !== false, blocked: () => null, canInvite: id => challenges.canChallenge(id), invite: id => emit('challenge.invite', id), send: id => emit('challenge.send', id),
      confirm: rules => emit('challenge.confirm', rules), confirmTeam: () => emit('challenge.confirmTeam'), accept: () => emit('challenge.accept'),
      decline: () => emit('challenge.decline'), cancel: () => emit('challenge.cancel'), dismiss: () => emit('challenge.dismiss'),
    };
    const cloud = svc.ctx.cloud!, account = cloud.account;
    const handle = mountOnlineStatus(cardRoot(), {
      ...svc.ctx, challenges,
      cloud: {
        ...cloud, friends: { view, poll: () => emit('friends.poll'), refresh: async () => emit('friends.refresh') },
        account: { open: account.open, get ready() { return true; }, get view() { return setup.guest ? { ...account.view, session: null, status: 'signed-out' as const } : account.view; } },
      },
    });
    svc.ctx.router.register(handle.def, handle.el);
    show = async next => {
      setup = next;
      const { online } = svc, team = next.team !== false;
      Object.assign(online, {
        cosmetics: online.cosmetics.map((c, i) => ({ ...c, name: ['Mika', 'Bo'][i] })),
        rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT }, ...(team ? { moves: MOVES_STANDARD, team: onlineTeam(TEAM_VERSION, { seats: [2, 0], level: 1 }) } : {}) },
      });
      Object.assign(online.conn as Mutable<typeof online.conn>, { phase: 'waiting', role: 'host', code: CODE, error: null, quick: false, privateRoom: false, policy: team ? TEAM_ROOM : UNRATED });
      handle.render();
      await until('#os-friends .fr-list, #os-friends .empty-state, #os-friends .fr-status');
      if (team) await until('#os-team .tm-court');
    };
    handle.open('resume');
    await state()();
  },
};

export { order } from './room-friends.decl';
export const catalogCases: LibraryCase[] = [roomFriends];
