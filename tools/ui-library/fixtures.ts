import type { UiContext, SessionView, SessionQuery, UiActions, ProfileActions, ScreenRegistry } from '../../src/ui/context';
import { inertCloud } from './cloud-fixture';
import { ScreenRouter, createHomeReturn } from '../../src/ui/router';
import { replay } from '../../src/ui/dom';
import { newTournament } from '../../src/tournament/model';
import { emptyInputPreferences, type InputSelection } from '../../src/profile/input-selection';
import { visibleFeatures } from '../../src/profile/features';
import { CUSTOM_DEFAULT } from '../../src/config/rules';
import { DEFAULT_BINDINGS, cloneBindings } from '../../src/config/bindings';
import { getLang, loadLang, setLang } from '../../src/i18n';
import { applyI18n } from '../../src/ui/i18n-dom';
import * as bindingsModule from '../../src/ui/screens/settings-bindings';
import type { SettingsBindingsModule } from '../../src/ui/screens/settings';
import type { LazyPart } from '../../src/ui/screens/types';
import type { AdminUi, AdminView } from '../../src/ui/contracts/admin';
import type { FixtureContext } from './types';

/** The admin port over a fixture view: every call emits `admin.<call>` and changes nothing. */
export function adminPorts(fixture: FixtureContext, view: AdminView): AdminUi {
  const emit = (name: string, value?: unknown) => fixture.emit({ name, value });
  return { view, refresh: async () => emit('admin.refresh'), loadAccounts: async cursor => emit('admin.loadAccounts', cursor), loadConnections: async () => emit('admin.loadConnections'), loadPlaytest: async query => emit('admin.loadPlaytest', query), loadPlaytestNumbers: async () => emit('admin.loadPlaytestNumbers'), savePlaytestNumbers: async (_numbers, from) => { emit('admin.savePlaytestNumbers', from); return 'failed'; },
    loadFeedbackRatings: async () => emit('admin.loadFeedbackRatings'), loadFeedback: async (kind, cursor) => emit('admin.loadFeedback', cursor ?? kind), watchFeedbackReplay: async id => { emit('admin.watchFeedbackReplay', id); return 'unplayable'; }, open: () => emit('admin.open') };
}

/** An admin view that is allowed and has read nothing yet; fresh per call, so no two mounts share one view object. */
export const idleAdminView = (): AdminView => ({ allowed: true, status: 'idle', stats: null, accounts: null, accountsStatus: 'idle', connections: null, connectionsStatus: 'idle', playtest: null, playtestStatus: 'idle', playtestNumbers: null, playtestNumbersStatus: 'idle', feedbackRatings: null, feedbackRatingsStatus: 'idle', feedback: null, feedbackStatus: 'idle', bugs: null, bugsStatus: 'idle' });

type SettingsVariant = 'default' | 'tilt-permission' | 'paused-participants' | 'admin';

export function settingsFixture(fixture: FixtureContext, variant: SettingsVariant): { ctx: UiContext; rerender(render: () => void): void } {
  const emit = (name: string, value?: unknown) => fixture.emit({ name, value });
  const unsupported = (name: string) => (..._args: unknown[]): never => {
    emit('unsupported', name); throw new Error(`Unsupported fixture port: ${name}`);
  };
  // An unused port fails at access rather than silently pretending a service/screen exists.
  const unavailable = <T extends object>(name: string): T => new Proxy({} as T, { get: (_target, key) => unsupported(`${name}.${String(key)}`)() });
  const paused = variant === 'paused-participants', tilt = variant === 'tilt-permission';
  let selection: InputSelection = tilt ? ['tilt'] : ['mouse', 'wasd', 'arrows'];
  let render = () => {};
  const router = new ScreenRouter();
  // The production return port; only the home screen's render is a fixture event, since no case mounts all three home screens.
  const home = createHomeReturn({
    router, render: id => emit('home.render', id),
    setTitle: text => { const title = document.getElementById('m-title'); if (title) title.textContent = text; },
    replay: id => { const el = document.getElementById(id); if (el) replay(el, true); },
  });
  const session: SessionView = {
    profile: null, profiles: [], stats: {}, firstMatch: null, daytime: 'noon', playtestNumbers: null, mode: paused ? '2p' : 'bot', level: 1, setsMode: 3, turbo: false,
    playerColor: 'Orange', botColorChoice: 'Blau', devs: ['wasd', 'arrows'], playerNames: ['Ada', 'Bo'], coopProf: [null, null],
    inputPreferences: emptyInputPreferences(), bindings: cloneBindings(DEFAULT_BINDINGS), custom: { ...CUSTOM_DEFAULT }, tour: newTournament(),
    fx: { gimmicks: true, clouds: true, sun: true, sea: true, shadows: true, particles: true, fps: false, screenShake: true },
    vibration: true, pointSound: 'whistle', touchJump: 'button', touchFixed: false, touchAutoHide: false, tiltSensitivity: 5,
    purist: false, newsRead: [], playCounts: { bot: 0, online: 0, '2p': 0, tournament: 0, bots: 0, event: 0, career: 0 }, lastPlayedMode: null, lang: fixture.locale, pausedFrom: paused ? 'play' : null, lastAwards: [null, null],
  };
  const query: SessionQuery = {
    phase: paused ? 'paused' : 'menu', menuMode: paused ? 'pause' : 'start',
    matchOverview: { participants: [{ name: 'Ada', color: '#ff7a1a', difficulty: null, skin: { id: 'bumps', parts: [] } }, { name: 'Bo', color: '#2f8cff', difficulty: null, skin: { id: 'bumps', parts: [] } }], maxSets: 3, speedFactor: 1, custom: false, customRules: null, pointPlayed: true },
    matchScore: { sets: [2, 1], setScores: [[15, 12], [9, 15], [15, 13]], stats: { longest: 4, smashes: [3, 1], faults: [0, 1] }, result: { givenUp: false, giver: null, winner: 0 } },
    get features() { return visibleFeatures(session); },
    tiltDenied: false, tiltReady: false, inputSelection: () => selection,
    twoHumans: () => paused, profileById: () => null, profileAt: () => null,
    blobColor: i => i ? '#2f8cff' : '#ff7a1a', sideColor: i => i ? '#2f8cff' : '#ff7a1a', botName: () => 'Bo',
    online: unavailable<SessionQuery['online']>('query.online'),
  };
  const actions: UiActions = {
    playAgain: () => { emit('match.again'); return true; },
    requestTilt: async () => { emit('settings.requestTilt', false); return false; },
    recalibrateTilt: () => emit('settings.recalibrateTilt'), saveSettings: () => emit('settings.save'),
    // The binding editor's table stays in this frame; the save always succeeds.
    saveBindings: async value => { session.bindings = value; emit('settings.bindings.save'); return true; },
    setPurist: value => { session.purist = value; emit('settings.purist', value); emit('settings.save'); },
    setLanguage: async value => { const changed = value !== getLang(); await loadLang(value); session.lang = value; emit('settings.save'); setLang(value); applyI18n(document); emit('settings.language', value); render(); return changed; },
    returnFromSettings: target => { emit('settings.return', target.kind); if (target.kind === 'pause') router.show('m-pause'); },
    showSettings: () => emit('settings.open'), openNews: unsupported('openNews'), openLeaderboard: from => emit('leaderboard.open', from), openFriends: () => emit('friends.open'),
    applyColors: unsupported('applyColors'), applyCoopProfiles: unsupported('applyCoopProfiles'), applyModeDefaults: unsupported('applyModeDefaults'),
    openPlaytest: unsupported('openPlaytest'),
    showQuests: unsupported('showQuests'), showProfile: unsupported('showProfile'), openNewProfile: unsupported('openNewProfile'), openPlayer: unsupported('openPlayer'), showOwnProfile: from => emit('own.show', from ?? 'menu'), openCredits: unsupported('openCredits'), openFeedback: unsupported('openFeedback'), openReplays: unsupported('openReplays'), openWatchList: () => emit('watch.list'), openRankedChoice: () => emit('ranked.choice'),
    openInventory: unsupported('openInventory'), openWardrobe: unsupported('openWardrobe'), focusMenuFigure: unsupported('focusMenuFigure'),
    buyItem: unsupported('buyItem'), resumeGame: unsupported('resumeGame'), startMatch: unsupported('startMatch'),
    toMainMenu: unsupported('toMainMenu'), giveUp: unsupported('giveUp'), showTournament: unsupported('showTournament'), applyProfileToPlayer1: unsupported('applyProfileToPlayer1'),
    secret: unsupported('secret'), newGame: unsupported('newGame'), newRound: unsupported('newRound'),
    exitToMenu: unsupported('exitToMenu'), leaveTournament: unsupported('leaveTournament'), online: unavailable<UiActions['online']>('actions.online'),
  };
  const profileActions: ProfileActions = {
    setInputs: value => { selection = [...value]; emit('profile.inputs', value); },
    setName: unsupported('profile.setName'), setCountry: unsupported('profile.setCountry'),
    draft: unsupported('profile.draft'), create: unsupported('profile.create'), switchTo: unsupported('profile.switchTo'),
    deleteActive: unsupported('profile.deleteActive'), createFromDraft: unsupported('profile.createFromDraft'),
    refreshButton: unsupported('profile.refreshButton'), equip: unsupported('profile.equip'), equipRandom: unsupported('profile.equipRandom'), preview: unsupported('profile.preview'),
    clearPreview: unsupported('profile.clearPreview'), unequip: unsupported('profile.unequip'), claimAchievement: unsupported('profile.claimAchievement'),
  };
  return {
    ctx: { session, query, actions, profileActions, router, home,
      screens: unavailable<ScreenRegistry>('screens'), replays: unavailable<UiContext['replays']>('replays'),
      hasFine: !tilt, hasCoarse: tilt, hasTilt: tilt, hasGamepadApi: true,
      // No pad in the frame: the gamepad set shows its saved buttons, locked; a capture never reports.
      bindingPad: { capture: () => { emit('settings.bindings.padCapture'); return () => {}; }, state: () => ({ connected: false, standard: true }) },
      // No pad in the frame: no claim is needed and a claim never reports; pad cases replace this port.
      padClaim: { fallback: () => null, lost: () => [null, null], state: () => ({ needed: false, sides: [null, null] }), claim: () => { emit('setup.padClaim'); return () => {}; } },
      cloud: variant === 'admin' ? { ...inertCloud(), admin: adminPorts(fixture, idleAdminView()) } : null,
      deviceEnv: () => ({ coarseOnly: tilt, shortSide: Math.min(innerWidth, innerHeight), gamepads: 0 }),
    },
    rerender: next => { render = next; },
  };
}

/** The Settings Input tab's bindings panel, here from the start: the game fetches it when that tab first shows (#2089). */
export const settingsBindings: LazyPart<SettingsBindingsModule> = { ready: () => bindingsModule, use: then => { then(bindingsModule); } };
