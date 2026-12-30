import { createFxState } from '../fx/state';
import { createAppState } from '../game/state';
import { seedPersonalityDraws } from './personality-pick';
import * as G from '../game/session';
import { onlineView } from '../game/online-match';
import { mathRng } from '../sim/rng';
import { newId } from '../profile/model';
import { createClouds, createGlitter } from '../fx/clouds';
import { createSandTexture } from '../render/background';
import { LocalStorageRepository, localStorageKv } from '../storage/local-storage-repository';
import { toast } from '../ui/components/toast';
import { t } from '../i18n';
import { setupCloud } from './cloud';
import { createAccountCloud } from './account-cloud';
import { accountRequestsFor } from './account-request';
import { BUILD_ID } from '../config/build';
import { applyLanguage, languageFromPath } from './language';
import { ChoiceJournal } from '../storage/choice-journal';
import type { SaveRepository } from '../storage/repository';
import { browserTabs, onAccountStoreWrite, onGuestSaveWrite } from './tabs';
import { TabSafeRepository } from '../storage/tab-safe-repository';
import { ReplayStore } from '../storage/replay-store';
import { ReplayService } from './replay-service';
import { isIdleMenu } from '../sim/phase-class';

type CollectionReason = 'explicit' | 'incoming' | 'scope';

/** The browser host: repositories, canvas, the one AppState and the render assets. Built once by bootstrap; everything else in src/app receives it. */
export type Host = Awaited<ReturnType<typeof createHost>>;

/**
 * Builds the host. Importing this module creates nothing; bootstrap calls this inside the error boundary.
 * With VITE_API_ORIGIN the local repository is wrapped for cloud backup; without it nothing changes (pixel builds, dev).
 * The order below (language, state, render assets) is the former module order: random names and assets draw from Math.random.
 */
export async function createHost() {
  const apiOrigin = (import.meta.env.VITE_API_ORIGIN as string | undefined) || '';
  const tabs = browserTabs(); // without Web Locks no tab can be the single owner: stay local
  const cloud = setupCloud(new LocalStorageRepository(() => newId(mathRng), undefined, apiOrigin ? undefined : tabs?.exclusive), apiOrigin && tabs ? {
    origin: apiOrigin, kv: localStorageKv(), fetch: (...a) => globalThis.fetch(...a), tabs,
    clock: () => Date.now(), schedule: (ms, fn) => { setTimeout(fn, ms); },
    onFailing: () => toast(t('toast.cloudFailing')),
  } : null);
  const guestSave = new TabSafeRepository(cloud.repo, localStorageKv()), guestCloud = { ...cloud, repo: guestSave };
  const accountListeners = new Set<() => void>();
  let collectionHandler: (reason: CollectionReason) => Promise<boolean> | boolean = () => false;
  /** The app rests in the menu: no match, no running tournament, no replay viewer, no online game. Reloads and the conflict popup wait for it. */
  /** The menu rests and no tournament runs: an incoming account collection may replace the session now. */
  const menuReady = (): boolean => isIdleMenu(S.match.phase) && S.tour.stage !== 'running';
  const inIdleMenu = (): boolean => menuReady() && !S.replayPlayer && ['idle', 'ended'].includes(onlineView(S).phase);
  const accountCloud = apiOrigin && tabs ? createAccountCloud({
    guest: guestCloud, kv: localStorageKv(), exclusive: tabs.exclusive, genId: () => newId(mathRng),
    requests: accountRequestsFor({ origin: apiOrigin, fetch: (...args) => globalThis.fetch(...args), build: BUILD_ID }),
    schedule: (ms, fn) => { setTimeout(fn, ms); },
    hidden: () => document.hidden,
    canApplyIncoming: menuReady,
    changed: () => { for (const listener of accountListeners) listener(); },
    canReloadNow: () => inIdleMenu(),
    onAccountStoreWrite,
    onCollectionChanged: reason => collectionHandler(reason),
  }) : null;

  // Records a profile switch or an input choice at once, so a reload before the locked write keeps it (#2920).
  const repo: SaveRepository = new ChoiceJournal(accountCloud?.repo ?? guestCloud.repo, {
    kv: localStorageKv(), scope: () => accountCloud?.repo.scope ?? null, pageId: `${performance.timeOrigin}`,
  });

  // Lazy: first lookup happens in wire()/boot(), not at construction.
  let canvasEl: HTMLCanvasElement | undefined, ctx2d: CanvasRenderingContext2D | undefined;
  const canvas = (): HTMLCanvasElement => canvasEl ??= document.getElementById('c') as HTMLCanvasElement;
  const ctx = (): CanvasRenderingContext2D => ctx2d ??= canvas().getContext('2d') as CanvasRenderingContext2D;

  // Visit language before the first random name: createAppState rolls the names (they are saved with the profile). A language
  // path wins over the browser language, as in boot(), so /en/ never loads the browser's table (#2163).
  await applyLanguage(null, undefined, languageFromPath(location.pathname));
  const app = createAppState({ rng: mathRng, createFxState });
  seedPersonalityDraws(app.session);   // #1724: the queued Random draws of the first two bot matches
  const S = app.session;
  const { devs, playerNames, fx, streaks, tour, match, fxState, hud } = S;
  const { confetti, particles, puffs, ripples, flagFlapT, gimmicks } = fxState;
  // Render assets: same draw order as the former module initialisation.
  const GLITTER = createGlitter(mathRng);
  const CLOUDS = createClouds(mathRng);
  const sandTex = createSandTexture(mathRng);

  return {
    app, S, devs, playerNames, fx, streaks, tour, match, fxState, hud,
    blobs: match.blobs, ball: match.ball,
    confetti, particles, puffs, ripples, flagFlapT, gimmicks,
    GLITTER, CLOUDS, sandTex,
    canvas, ctx,
    accountCloud,
    /** Device settings bypass the account collection; history must never enter profile sync. */
    deviceRepo: guestCloud.repo,
    repo,
    /** Keeps the guest save in memory up to date with other tabs, from now on; `changed` repaints. Never touches an account save. */
    followGuestSave(changed: () => void): void {
      onGuestSaveWrite(() => {
        if ((accountCloud?.repo.playsGuest() ?? true) && guestSave.takeIn({ profiles: S.profiles, stats: S.stats, streaks })) changed();
      });
    },
    replayService: new ReplayService(new ReplayStore(localStorageKv())),
    /** Started after local play is ready and the initial identity query has settled. */
    startCloud: (): Promise<void> => (accountCloud ?? guestCloud).start(),
    inIdleMenu,
    menuReady,
    /** Screen updates never own storage or session transitions. */
    onAccountCloudChange(listener: () => void): void { accountListeners.add(listener); },
    /** Bootstrap installs the handler once local state and screens are ready. */
    onAccountCollectionChange(handler: (reason: CollectionReason) => Promise<boolean> | boolean): void { collectionHandler = handler; },
    buzz(ms: number | number[]): void { if (!S.vibration) return; try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} },
    // Thin wrappers: session logic lives in src/game/session.ts (wrappers with host deps live in wiring).
    twoHumans: () => G.twoHumans(app),
    isBot: (idx: number) => G.isBot(app, idx),
    nameOf: (i: number) => G.nameOf(app, i),
    applyColors: (reroll: boolean) => G.applyColors(app, reroll, mathRng),
    resetPositions: () => G.resetPositions(app, mathRng),
  };
}
