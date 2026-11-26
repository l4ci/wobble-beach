import type { Host } from './host';
import type { QuestState } from '../config/quests';
import { createPersistence, type Persistence } from './persistence';
import { createQuests, type Quests } from './quests';
import { createProfileService, type ProfileService } from './profile-service';
import type { CommandResult, EconomyCommand, EconomyMode } from './economy-service';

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
  /** An intentional activation of the profile: the W01 visit and the economy read (#1549). */
  activated: ((profileId: string) => void) | null;
  mode: ((profileId: string) => EconomyMode) | null;
  command: ((cmd: EconomyCommand) => Promise<CommandResult>) | null;
  view: ((profileId: string) => { gold: number; owned: readonly string[] } | null) | null;
  /** The quests the player sees (#1549): undefined while the client owns them, else the server's state (null: none read). */
  quests: ((profileId: string) => QuestState | null | undefined) | null;
  /** The profile was deleted: its waiting results go. */
  dropped: ((profileId: string) => void) | null;
}

/** Builds the services on a host. Construction only: nothing loads, saves or listens here. */
export function createCore(host: Host): AppCore {
  const persistence = createPersistence(host);
  const economyHook: EconomyHook = { live: null, xp: null, activated: null, mode: null, command: null, view: null, quests: null, dropped: null };
  const quests = createQuests({ S: host.S, repo: host.repo, reportSave: persistence.reportSave, visited: id => economyHook.activated?.(id), server: id => economyHook.quests?.(id) });
  const boardHook: AppCore['boardHook'] = { run: null };
  const profiles = createProfileService({
    host, persistence, quests, boardChanged: () => boardHook.run?.(),
    economy: { live: id => economyHook.live?.(id) ?? false, xp: id => economyHook.xp?.(id) ?? null, activated: id => economyHook.activated?.(id),
      mode: id => economyHook.mode?.(id) ?? (economyHook.live?.(id) ? 'live' : 'local'),
      command: cmd => economyHook.command?.(cmd) ?? Promise.resolve({ kind: 'failed' }),
      view: id => economyHook.view?.(id) ?? null,
    },
    profileDeleted: id => economyHook.dropped?.(id),
  });
  return { host, persistence, quests, profiles, boardHook, economyHook };
}
