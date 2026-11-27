import { createEconomyPort, type EconomyPort, type EconomyPortDeps, type ServerEconomy } from '../../../../src/app/economy-port';
import type { ProfileStats } from '../../../../src/config/types';
import { statsIn } from '../../../../src/profile/model';

export interface PortInputs {
  S: { stats: Record<string, ProfileStats> };
  persistence: { saveProfile(): void; saveStatsOf(profileId: string): void };
  claimQuest?: EconomyPortDeps['claimQuest'];
  /** The server's economy, connected at once; absent: every profile is `local`. */
  server?: ServerEconomy | null;
}

/** The economy port as `core.ts` builds it, on a test's session and persistence. */
export function economyPortOf(o: PortInputs): EconomyPort {
  const { port, connect } = createEconomyPort({
    stats: p => statsIn(o.S.stats, p.id), saveProfile: () => o.persistence.saveProfile(), saveStats: id => o.persistence.saveStatsOf(id),
    claimQuest: o.claimQuest ?? (async () => 0),
  });
  if (o.server) connect(o.server);
  return port;
}
