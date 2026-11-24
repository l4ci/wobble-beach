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
}

/** Builds the services on a host. Construction only: nothing loads, saves or listens here. */
export function createCore(host: Host): AppCore {
  const persistence = createPersistence(host);
  const quests = createQuests({ S: host.S, repo: host.repo, reportSave: persistence.reportSave });
  const boardHook: AppCore['boardHook'] = { run: null };
  const profiles = createProfileService({ host, persistence, quests, boardChanged: () => boardHook.run?.() });
  return { host, persistence, quests, profiles, boardHook };
}
