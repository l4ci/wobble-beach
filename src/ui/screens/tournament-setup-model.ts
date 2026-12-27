import type { Profile } from '../../config/types';
import { effectiveDevice, resolveActiveRef } from '../../profile/player-slots';
import { ownedColors } from '../../profile/colors';
import { newPlayerStats, type TourPlayer } from '../../tournament/model';
import { dedupeTourColors, type ColorPoolOf } from '../../tournament/bracket';
import type { SessionQuery, SessionView } from '../context';

/** The players of the tournament setup and their profiles: the start syncs them before the screen itself is there (#2980). */
export function tournamentPlayers(ctx: { session: SessionView; query: Pick<SessionQuery, 'inputSelection' | 'profileById' | 'tiltDenied'> }) {
  const s = ctx.session, tour = s.tour;
  const poolOf: ColorPoolOf = pl => ownedColors((pl.profileId ? ctx.query.profileById(pl.profileId) : null) ?? s.profile);
  function profilePlayer(p?: Profile): TourPlayer {
    const q = p || s.profile!;
    return { name: q.name, color: q.color, device: effectiveDevice(ctx.query.inputSelection(q.id)[0], ctx.query.tiltDenied), stats: newPlayerStats(), profileId: q.id };
  }
  function syncProfiles(): void {   // sync profile slots with the current profile data; deleted profiles release
    for (const pl of tour.players) {
      pl.profileId = resolveActiveRef(pl.profileId, s.profile ? s.profile.id : null);
      if (!pl.profileId) continue;
      const p = ctx.query.profileById(pl.profileId);
      if (!p) { pl.profileId = null; continue; }
      pl.name = p.name; pl.color = p.color; if (!pl.device || pl.device === 'auto') pl.device = profilePlayer(p).device;
    }
    dedupeTourColors(tour.players, poolOf);
  }
  return { poolOf, profilePlayer, syncProfiles };
}
