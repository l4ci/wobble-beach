import type { Host } from './host';
import { createPersistence, type Persistence } from './persistence';
import { createQuests, type Quests } from './quests';
import { createProfileService, type ProfileService } from './profile-service';
import { createEconomyPort, type ServerEconomy } from './economy-port';
import type { AchievementRewardsUi } from '../ui/context';
import type { ResultQueue } from './result-queue';
import { statsIn } from '../profile/model';
import { toast } from '../ui/components/toast';
import { updateProfileButton } from '../ui/screens/profile';
import { toastResultNotSaved } from '../ui/components/result-notice';
import { localInputCapabilities } from '../ui/device';

/** What bootstrap and wiring pass to the app modules: the host plus the services built on it. */
export interface AppCore {
  host: Host;
  persistence: Persistence;
  quests: Quests;
  profiles: ProfileService;
  /** Set by the account wiring: runs after every profile save so the public board entry can follow. */
  boardHook: { run: (() => void) | null };
  /**
   * Binds the server's economy and its result queue (#1346). Both need the identity, which the account wiring builds after
   * this core; until it calls this, and without an account API, every profile is `local`.
   */
  /** Runs after a profile is deleted, with its id (the open match of that profile goes with it, #2407). */
  onProfileDeleted(listener: (profileId: string) => void): void;
  connectServer(server: { economy: ServerEconomy; rewards?: Pick<AchievementRewardsUi, 'tiers'>; queue: Pick<ResultQueue, 'dropProfile'> }): void;
}

/** Builds the services on a host. Construction only: nothing loads, saves or listens here. */
export function createCore(host: Host): AppCore {
  const persistence = createPersistence(host);
  const boardHook: AppCore['boardHook'] = { run: null };
  let queue: Pick<ResultQueue, 'dropProfile'> | null = null;
  const deleted: ((profileId: string) => void)[] = [];
  const quests = createQuests({ S: host.S, repo: host.repo, reportSave: persistence.reportSave, visited: id => economy.port.activated(id), server: id => economy.port.quests(id), guest: () => host.accountCloud?.repo.playsGuest() ?? true });
  const economy = createEconomyPort({
    stats: p => statsIn(host.S.stats, p.id), saveProfile: () => { persistence.saveProfile(); boardHook.run?.(); }, saveStats: id => persistence.saveStatsOf(id),
    claimQuest: (id, instanceId, opts) => quests.claimQuest(id, instanceId, opts),
  });
  const profiles = createProfileService({
    host, persistence, quests, boardChanged: () => boardHook.run?.(), economy: economy.port, profileDeleted: id => { queue?.dropProfile(id); for (const listener of deleted) listener(id); },
    ui: { toast, profileButton: updateProfileButton, resultNotSaved: toastResultNotSaved, inputCapabilities: localInputCapabilities },
  });
  return { host, persistence, quests, profiles, boardHook, onProfileDeleted: listener => { deleted.push(listener); }, connectServer(server) { economy.connect(server.economy, server.rewards); queue = server.queue; } };
}
