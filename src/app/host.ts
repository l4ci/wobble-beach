import { createFxState } from '../fx/state';
import { createAppState } from '../game/state';
import * as G from '../game/session';
import { mathRng } from '../sim/rng';
import { newId } from '../profile/model';
import { createClouds, createGlitter } from '../fx/clouds';
import { createSandTexture } from '../render/background';
import { LocalStorageRepository, localStorageKv } from '../storage/local-storage-repository';
import { toast } from '../ui/components/toast';
import { t } from '../i18n';
import { setupCloud } from './cloud';
import { createAccountCloud } from './account-cloud';
import { applyLanguage } from './language';
import { browserTabs, onAccountStoreWrite } from './tabs';
import { ReplayStore } from '../storage/replay-store';
import { ReplayService } from './replay-service';
import { isIdleMenu } from '../sim/phase-class';

// Host singletons: repository, canvas, the one AppState and the render assets. Everything else in src/app builds on these.
// With VITE_API_ORIGIN the local repository is wrapped for cloud backup; without it nothing changes (pixel builds, dev).
const apiOrigin = (import.meta.env.VITE_API_ORIGIN as string | undefined) || '';
const tabs = browserTabs(); // without Web Locks no tab can be the single owner: stay local
const guestCloud = setupCloud(new LocalStorageRepository(() => newId(mathRng), undefined, apiOrigin ? undefined : tabs?.exclusive), apiOrigin && tabs ? {
  origin: apiOrigin, kv: localStorageKv(), fetch: (...a) => globalThis.fetch(...a), tabs,
  clock: () => Date.now(), schedule: (ms, fn) => { setTimeout(fn, ms); },
  onFailing: () => toast(t('toast.cloudFailing')),
} : null);
const accountListeners = new Set<() => void>();
type CollectionReason = 'explicit' | 'incoming' | 'scope';
let collectionHandler: (reason: CollectionReason) => Promise<boolean> | boolean = () => false;
/** Screen updates never own storage or session transitions. */
export function onAccountCloudChange(listener: () => void): void { accountListeners.add(listener); }
/** Bootstrap installs the handler once local state and screens are ready. */
export function onAccountCollectionChange(handler: (reason: CollectionReason) => Promise<boolean> | boolean): void { collectionHandler = handler; }
/** The app rests in the menu: no match, no running tournament, no replay viewer, no online game. Reloads and the conflict popup wait for it. */
export const inIdleMenu = (): boolean => isIdleMenu(S.match.phase) && S.tour.stage !== 'running' && !S.replayPlayer && ['idle', 'ended'].includes(S.online.phase);
export const accountCloud = apiOrigin && tabs ? createAccountCloud({
  guest: guestCloud, kv: localStorageKv(), exclusive: tabs.exclusive, genId: () => newId(mathRng),
  origin: apiOrigin, fetch: (...args) => globalThis.fetch(...args),
  schedule: (ms, fn) => { setTimeout(fn, ms); },
  hidden: () => document.hidden,
  canApplyIncoming: () => isIdleMenu(S.match.phase) && S.tour.stage !== 'running',
  changed: () => { for (const listener of accountListeners) listener(); },
  canReloadNow: () => inIdleMenu(),
  onAccountStoreWrite,
  onCollectionChanged: reason => collectionHandler(reason),
}) : null;
document.addEventListener('visibilitychange', () => { if (!document.hidden) accountCloud?.resume(); });
/** Device settings bypass the account collection; history must never enter profile sync. */
export const deviceRepo = guestCloud.repo;
export const repo = accountCloud?.repo ?? guestCloud.repo;
export const replayService = new ReplayService(new ReplayStore(localStorageKv()));
/** Started after local play is ready and the initial identity query has settled. */
export const startCloud = (): Promise<void> => (accountCloud ?? guestCloud).start();

// Lazy: first lookup happens in wire()/boot(), not at module evaluation.
let canvasEl: HTMLCanvasElement | undefined, ctx2d: CanvasRenderingContext2D | undefined;
export const canvas = (): HTMLCanvasElement => canvasEl ??= document.getElementById('c') as HTMLCanvasElement;
export const ctx = (): CanvasRenderingContext2D => ctx2d ??= canvas().getContext('2d') as CanvasRenderingContext2D;

// ---------- Zustand (lebt in src/game/state.ts; hier nur Aliase auf dieselben Objekte) ----------
// Browser-Sprache vor dem ersten Zufallsnamen: createAppState würfelt die Namen schon beim Laden des Moduls (sie werden mitgespeichert)
await applyLanguage(null);   // Top-level await: the table of the browser language arrives before the names are rolled.
export const app = createAppState({ rng: mathRng, createFxState });
export const S = app.session;
export const { devs, playerNames, fx, streaks, tour, match, fxState, hud } = S;
export const blobs = match.blobs, ball = match.ball;
export const { confetti, particles, puffs, ripples, flagFlapT, gimmicks } = fxState;

export function buzz(ms: number | number[]): void { if (!S.vibration) return; try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} }

// Dünne Wrapper: Session-Logik lebt in src/game/session.ts (Wrapper ohne Host-deps; die mit deps stehen in wiring.ts)
export const twoHumans = () => G.twoHumans(app);
export const isBot = (idx: number) => G.isBot(app, idx);
export const nameOf = (i: number) => G.nameOf(app, i);
export const applyColors = (reroll: boolean) => G.applyColors(app, reroll, mathRng);
export const resetPositions = () => G.resetPositions(app, mathRng);

// Rendering lebt in src/render; hier nur Modul-Init der Zufallsobjekte (Reihenfolge wie im Original)
export const GLITTER = createGlitter(mathRng);
export const CLOUDS = createClouds(mathRng);
export const sandTex = createSandTexture(mathRng);
