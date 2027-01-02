import { t, type TextKey } from '../../../src/i18n';
import type { TeamLook } from '../../../src/profile/team-look';
import type { TeamPorts } from '../../../src/ui/contracts/team';
import type { LineUp, Seat, TeamControl } from '../../../src/ui/screens/team-setup-model';
import { cardRoot, screenSrc as src } from '../case-setup';
import { cur, serviceModel, setCurrent } from '../net-fixture';
import { until } from '../acts';
import { matchLengthLabel } from '../../../src/ui/components/rule-names';
import { diffKey } from '../../../src/ui/text-keys';
import { TEAM_ROOM } from '../../../src/config/match-policy';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '../../../src/config/net';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { onlineTeam, type TeamPlace } from '../../../src/config/team';
import { TEAM_VERSION } from '../../../src/sim/tower-port';
import type { FixtureContext, LibraryCase } from '../types';
import { decl } from './team.decl';
export { order } from './team.decl';

const key = (path: TextKey, params?: Record<string, string | number>) => () => t(path, params);
const seat = (person: number, control: TeamControl): Seat => ({ person, control });
/** The player's own control: touch on a phone, else the arrow keys. Places 0 and 2 are left (back, net), 3 and 1 right (net, back). */
const lineUps = (own: TeamControl): Record<string, LineUp> => ({
  solo: [null, null, seat(0, own), null],
  together: [seat(1, 'wasd'), null, seat(0, own), null],
  against: [null, seat(1, 'wasd'), seat(0, own), null],
  four: [seat(1, 'wasd'), seat(3, 'pad2'), seat(0, own), seat(2, 'pad1')],
});
let show: ((state: string) => void) | null = null;
const act = (state: string) => (): void => { if (!show) throw new Error('No team set-up fixture is mounted'); show(state); };

const setupCase: LibraryCase = {
  ...decl('team-setup'), title: 'Two against two · Set-up', group: 'Screens', owners: ['m-team'],
  description: 'Four wobbles on the court; a tap on a place changes who plays there (#3000). States: one person and three bots, two people on one side, two on opposite sides, four people, a name of two words, a name of 18 characters, the choice for one place, and the open rules: the standard ones, Custom ones and their last tab (#3338). View fixture with two gamepads: no match starts.',
  sources: [src('team-setup.ts', 'mountTeamSetup', '#m-team')], obligations: ['The rules of the line-up are covered by tests/unit/ui/team-setup-model.test.ts.'], capabilities: 'Real screen factory; controlled team port.',
  expectations: [
    { state: 'solo', selector: '.tm-place.me .tm-plate small i', text: () => `(${t('menu.you')})`, act: act('solo') },
    { state: 'solo', selector: '#tm-l-diff', text: key('menu.setup.bot') },
    { state: 'solo', selector: '#tm-m-rules-head[aria-expanded="false"] #tm-m-rules-sub', text: () => [matchLengthLabel(3), t('menu.setup.speedNormal')].join(' · ') },
    { state: 'together', selector: '[data-place="0"] .tm-plate b', text: key('menu.playerN', { n: 2 }), act: act('together') },
    { state: 'against', selector: '[data-place="1"] .tm-plate b', text: key('menu.playerN', { n: 2 }), act: act('against') },
    { state: 'four', selector: '[data-place="3"] .tm-plate b', text: key('menu.playerN', { n: 3 }), absent: '#tm-r-diff:not([hidden])', act: act('four') },
    { state: 'longer-name', selector: '.tm-place.me .tm-plate b', text: () => 'Captain Crab', act: act('longer-name') },
    { state: 'long-name', selector: '.tm-place.me .tm-plate small i', text: () => `(${t('menu.you')})`, act: act('long-name') },
    { state: 'choosing', selector: '#tm-pop:not([hidden]) h1', text: () => 'Mika', act: act('choosing') },
    { state: 'rules', selector: '#tm-m-rules-head[aria-expanded="true"]', act: act('rules') },
    { state: 'rules', selector: '#tm-r-sets:not([hidden]) #tm-l-sets', text: key('menu.setup.sets') },
    { state: 'rules', selector: '#tm-r-speed:not([hidden]) #tm-l-speed', text: key('menu.setup.speed') },
    { state: 'custom', selector: '#rules-tm-cu-:not([hidden]) #l-tm-cu-points', text: key('menu.setup.points'), absent: '#tm-r-sets:not([hidden])', act: act('custom') },
    { state: 'custom', selector: '#reset-tm-cu-:not([hidden])', role: 'button' },
    { state: 'custom-special', selector: '#panel-tm-cu-special:not([hidden]) #l-tm-cu-time', text: key('menu.setup.time'), act: act('custom-special') },
  ],
  mount: async (fixture: FixtureContext) => {
    const [{ mountTeamSetup }, { hasFine }, svc] = await Promise.all([import('../../../src/ui/screens/team-setup'), import('../../../src/ui/device'), serviceModel(fixture, { account: 'signed-in', profile: true, board: {} })]);
    const all = lineUps(hasFine() ? 'arrows' : 'touch');
    let name = 'Mika';
    const own = (): TeamLook => ({ name, color: 'Blau', skin: { id: 'default', parts: [] } });
    const port: TeamPorts = {
      load: () => Promise.resolve(), own, pads: () => [0, 1], padsChanged: () => {}, padJump: () => {},
      start: ({ seats, level }) => fixture.emit({ name: 'team.start', value: `${seats.map(c => c ?? 'bot').join(' ')}, level ${level}` }),
    };
    svc.ctx.team = port;
    const handle = mountTeamSetup(cardRoot(), svc.ctx);
    svc.ctx.router.register(handle.def, handle.el); handle.open();
    show = state => {
      if (!document.getElementById('tm-pop')!.hidden) document.getElementById('tm-pop-close')!.click();
      name = { 'longer-name': 'Captain Crab', 'long-name': 'Maximiliane Sonnen' }[state] ?? 'Mika';
      handle.showLineUp([...(all[state] ?? all.solo!)] as unknown as LineUp);
      const { custom } = svc.ctx.session, special = state === 'custom-special', open = ['rules', 'custom', 'custom-special'].includes(state), head = document.getElementById('tm-m-rules-head')!;
      custom.on = special || state === 'custom';
      if (custom.on) Object.assign(custom, { points: 21, arena: 3, time: 90 });
      handle.render();
      if (open !== (head.getAttribute('aria-expanded') === 'true')) head.click();
      if (custom.on) document.getElementById(`tab-tm-cu-${special ? 'special' : 'basic'}`)!.click();
      if (state === 'choosing') document.querySelector<HTMLElement>('.tm-place.me')!.click();
    };
    show('solo');
  },
};

const CODE = ROOM_CODE_ALPHABET.slice(0, ROOM_CODE_LENGTH);
const looks = [{ name: 'Mika', color: 'Blau', skin: { id: 'bumps', parts: ['cowboyhat'] } }, { name: 'Bo', color: 'Gelb', skin: { id: 'bumps', parts: ['glasses'] } }].map(l => ({ ...l, country: 'DE', level: 4 }));
/** Puts the room into a state: the connection, and who has which place. */
const room = (conn: Record<string, unknown>, seats: [TeamPlace, TeamPlace] = [2, 1], names = ['Mika', 'Bo']) => async (): Promise<void> => {
  const { online, render } = cur();
  document.getElementById('os-pop-close')?.click();
  Object.assign(online, { cosmetics: looks.map((l, i) => ({ ...l, name: names[i] })), rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT }, team: onlineTeam(TEAM_VERSION, { seats, level: 1 }) } });
  Object.assign(online.conn, { role: 'host', code: CODE, error: null, quick: false, privateRoom: false, policy: TEAM_ROOM }, conn);
  render();
  await until('#os-team .tm-court'); await until('#os-code');
};
const roomCase: LibraryCase = {
  ...decl('team-room'), title: 'Two against two · Room of two devices', group: 'Screens', owners: ['m-online-status'],
  description: 'The room of a 2v2 match between two devices (#3000), on the status board: the host waits with code, link and QR code; the other player is here, on the other side or on the same one; what the guest sees; the other person left (host and guest); another version; names of two words and of 18 characters. A tap on a bot moves the own wobble there. On a phone held sideways the QR code opens from its button. View fixture: the real screen reads a controlled OnlineView, and the host grants every wish.',
  sources: [src('team-room.ts', 'mountTeamRoom / roomCourt / roomStatus', '#os-team'), src('online-status.ts', 'mountOnlineStatus', '#m-online-status')],
  obligations: ['The agreement on the places is covered by tests/unit/net/team-handshake.test.ts and tests/engines/team-room.spec.ts.'], capabilities: 'Real status board with the real room; share and clipboard are denied by the frame.',
  expectations: [
    { state: 'waiting', selector: '#os-title', text: key('team.online.waiting'), act: room({ phase: 'waiting' }) },
    { state: 'waiting', selector: '[data-place="1"].free .tm-plate b', text: key('cup.free') },
    { state: 'waiting', selector: '#os-invite:not([hidden]) #os-code', text: CODE, absent: '#os-start:not([hidden])' },
    { state: 'joined', selector: '#os-title', text: key('team.online.here', { name: 'Bo' }), act: room({ phase: 'found' }) },
    { state: 'joined', selector: '#os-start.primary:not([hidden])', absent: '#os-invite:not([hidden]), #os-players:not([hidden])' },
    { state: 'joined', selector: '#tr-level .strip-opt[aria-pressed="true"]', text: () => t(diffKey(1)) },
    { state: 'full-side', selector: '[data-side="0"] [data-place="0"] .tm-plate b', text: 'Bo', act: room({ phase: 'found' }, [2, 0]) },
    { state: 'guest', selector: '#os-title', text: key('online.status.waitStart', { name: 'Mika' }), absent: '#os-start:not([hidden]), .tm-level:not([hidden])', act: room({ phase: 'found', role: 'guest' }) },
    { state: 'guest', selector: '[data-place="1"].me .tm-plate small i', text: () => `(${t('menu.you')})` },
    { state: 'left', selector: '#os-title', text: key('team.online.gone'), absent: '#os-team:not([hidden])', act: room({ phase: 'failed', error: 'closed' }) },
    { state: 'left', selector: '#os-retry.primary:not([hidden])', absent: '#os-quick-instead:not([hidden])' },
    { state: 'left-guest', selector: '#os-title', text: key('team.online.gone'), absent: '#os-retry:not([hidden])', act: room({ phase: 'failed', error: 'closed', role: 'guest' }) },
    { state: 'version', selector: '#os-reload.primary:not([hidden])', act: room({ phase: 'failed', error: 'version' }) },
    { state: 'longer-names', selector: '[data-place="2"].me .tm-plate b', text: () => 'Captain Crab', act: room({ phase: 'found' }, [2, 1], ['Captain Crab', 'Null-Worm']) },
    { state: 'longer-names', selector: '[data-place="1"] .tm-plate b', text: () => 'Null-Worm' },
    { state: 'longest-names', selector: '[data-place="2"].me .tm-plate small i', text: () => `(${t('menu.you')})`, act: room({ phase: 'found' }, [2, 1], ['Maximiliane Sonnen', 'Bartholomäus Weiss']) },
    { state: 'qr-code', selector: '#os-pop:not([hidden]) h1', text: key('online.qr.title'), act: async () => { await room({ phase: 'waiting' })(); await until('#os-qr-open'); document.getElementById('os-qr-open')!.click(); } },
    { state: 'qr-code', selector: '#os-qr:not([hidden]) svg[role="img"]', act: () => until('#os-qr:not([hidden]) svg') },
  ],
  mount: async fixture => {
    const [{ mountOnlineStatus }, svc] = await Promise.all([import('../../../src/ui/screens/online-status'), serviceModel(fixture, {})]);
    const handle = mountOnlineStatus(cardRoot(), svc.ctx);
    svc.ctx.router.register(handle.def, handle.el); svc.ctx.router.show('m-online-status');
    svc.setRender(() => { handle.render(); });
    setCurrent({ ...svc, render: () => { handle.render(); } });
    await room({ phase: 'waiting' })();
  },
};

export const catalogCases: LibraryCase[] = [setupCase, roomCase];
