import { t, type TextKey } from '../../../src/i18n';
import type { TeamLook } from '../../../src/profile/team-look';
import type { TeamPorts } from '../../../src/ui/contracts/team';
import type { LineUp, Seat, TeamControl } from '../../../src/ui/screens/team-setup-model';
import { cardRoot, screenSrc as src } from '../case-setup';
import { serviceModel } from '../net-fixture';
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
const COLORS = ['Blau', 'Koralle', 'Mint', 'Gelb'] as const;
let show: ((state: string) => void) | null = null;
const act = (state: string) => (): void => { if (!show) throw new Error('No team set-up fixture is mounted'); show(state); };

const setupCase: LibraryCase = {
  ...decl('team-setup'), title: 'Two against two · Set-up', group: 'Screens', owners: ['m-team'],
  description: 'Four wobbles on the court; a tap on a place changes who plays there (#3000). States: one person and three bots, two people on one side, two on opposite sides, four people, a name of 18 characters, and the choice for one place. View fixture with two gamepads: no match starts.',
  sources: [src('team-setup.ts', 'mountTeamSetup', '#m-team')], obligations: ['The rules of the line-up are covered by tests/unit/ui/team-setup-model.test.ts.'], capabilities: 'Real screen factory; controlled team port.',
  expectations: [
    { state: 'solo', selector: '.tm-place.me .tm-plate b i', text: () => `(${t('menu.you')})`, act: act('solo') },
    { state: 'solo', selector: '.tm-level b', text: key('team.bots') },
    { state: 'together', selector: '[data-place="0"] .tm-plate b', text: key('menu.playerN', { n: 2 }), act: act('together') },
    { state: 'against', selector: '[data-place="1"] .tm-plate b', text: key('menu.playerN', { n: 2 }), act: act('against') },
    { state: 'four', selector: '[data-place="3"] .tm-plate b', text: key('menu.playerN', { n: 3 }), absent: '.tm-level:not([hidden])', act: act('four') },
    { state: 'long-name', selector: '.tm-place.me .tm-plate b i', text: () => `(${t('menu.you')})`, act: act('long-name') },
    { state: 'choosing', selector: '#tm-pop:not([hidden]) h1', text: key('team.who'), act: act('choosing') },
  ],
  mount: async (fixture: FixtureContext) => {
    const [{ mountTeamSetup }, { hasFine }, svc] = await Promise.all([import('../../../src/ui/screens/team-setup'), import('../../../src/ui/device'), serviceModel(fixture, { account: 'signed-in', profile: true, board: {} })]);
    const all = lineUps(hasFine() ? 'arrows' : 'touch');
    let name = 'Mika';
    const look = (person: number): TeamLook => ({ name: person ? t('menu.playerN', { n: person + 1 }) : name, color: COLORS[person]!, skin: { id: 'default', parts: [] } });
    const port: TeamPorts = {
      load: () => Promise.resolve(), look, pads: () => 2, padsChanged: () => {}, padJump: () => {},
      start: (l, level) => fixture.emit({ name: 'team.start', value: `${l.map(s => s ? s.control : 'bot').join(' ')}, level ${level}` }),
    };
    svc.ctx.team = port;
    const handle = mountTeamSetup(cardRoot(), svc.ctx);
    svc.ctx.router.register(handle.def, handle.el); handle.open();
    show = state => {
      if (!document.getElementById('tm-pop')!.hidden) document.getElementById('tm-pop-close')!.click();
      name = state === 'long-name' ? 'Maximiliane Sonnen' : 'Mika';
      handle.showLineUp([...(all[state] ?? all.solo!)] as unknown as LineUp);
      if (state === 'choosing') document.querySelector<HTMLElement>('.tm-place.me')!.click();
    };
    show('solo');
  },
};

export const catalogCases: LibraryCase[] = [setupCase];
