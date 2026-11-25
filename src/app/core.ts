import type { Host } from './host';
import { createPersistence, type Persistence } from './persistence';
import { createQuests, type Quests } from './quests';
import { createProfileService, type ProfileService } from './profile-service';

/** What bootstrap and wiring pass to the app modules: the host plus the services built on it. */
export interface AppCore {
  host: Host;
  persistence: Persistence;
  quests: Quests;
  profiles: ProfileService;
  /** Set by the account wiring: runs after every profile save so the public board entry can follow. */
  boardHook: { run: (() => void) | null };
  /**
   * Set by the account wiring (#1346): the server's economy and the result queue, which are built after the profile service.
   * Absent in a core built by hand; the profile service then runs as before.
   */
  economyHook?: EconomyHook;
}
export interface EconomyHook {
  live: ((profileId: string) => boolean) | null;
  xp: ((profileId: string) => number | null) | null;
  activated: ((profileId: string) => void) | null;
  /** The profile was deleted: its waiting results go. */
  dropped: ((profileId: string) => void) | null;
}

/** Builds the services on a host. Construction only: nothing loads, saves or listens here. */
export function createCore(host: Host): AppCore {
  const persistence = createPersistence(host);
  const quests = createQuests({ S: host.S, repo: host.repo, reportSave: persistence.reportSave });
  const boardHook: AppCore['boardHook'] = { run: null };
  const economyHook: EconomyHook = { live: null, xp: null, activated: null, dropped: null };
  const profiles = createProfileService({
    host, persistence, quests, boardChanged: () => boardHook.run?.(),
    economy: { live: id => economyHook.live?.(id) ?? false, xp: id => economyHook.xp?.(id) ?? null, activated: id => economyHook.activated?.(id) },
    profileDeleted: id => economyHook.dropped?.(id),
  });
  return { host, persistence, quests, profiles, boardHook, economyHook };
}
