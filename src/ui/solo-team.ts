import { t } from '../i18n';
import { teamDevice } from '../config/team';
import { preferredInputs } from '../profile/input-selection';
import type { SessionView } from './context';
import type { TeamPorts, TeamStart } from './contracts/team';
import { hasFine, hasTilt, localInputCapabilities } from './device';
import { controlsFor, lineUpOf, looksOf, seatsOf, startLineUp, type TeamControl } from './screens/team-setup-model';

/** The controls this device has for the people of a match of two against two (#3000). */
export const teamControls = (port: Pick<TeamPorts, 'pads'>): TeamControl[] => controlsFor({ phone: !hasFine(), tilt: hasTilt(), pads: port.pads() });

/** The player's usual control, when this device has it. */
export function ownTeamControl(session: Pick<SessionView, 'inputPreferences' | 'profile'>, free: readonly TeamControl[]): TeamControl {
  const usual = preferredInputs(session.inputPreferences, session.profile?.id ?? null, localInputCapabilities());
  for (const d of usual) { const c = free.find(o => teamDevice(o) === d); if (c) return c; }
  return free[0]!;
}

/** One person with three bots, without the set-up screen: the 2v2 of the playtest (#3338). */
export function soloTeam(session: Parameters<typeof ownTeamControl>[0], port: Pick<TeamPorts, 'own' | 'pads'>): Pick<TeamStart, 'bots' | 'seats' | 'looks'> {
  const line = startLineUp(ownTeamControl(session, teamControls(port))), bot = t('menu.setup.bot');
  return { bots: lineUpOf(line), seats: seatsOf(line), looks: looksOf(line, port.own(), { guest: () => bot, bot }) };
}
