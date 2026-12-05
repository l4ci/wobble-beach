import { decl } from './quests.decl';
export { order } from './quests.decl';
import { t } from '../../../src/i18n';
import type { QuestInstance, QuestState } from '../../../src/config/quests';
import type { FixtureContext, LibraryCase, StateExpectation } from '../types';
import type { QuestEvent } from '../../../src/ui/contracts/quests';
import { screenModel, demoProfile } from '../screen-fixture';
import { click } from '../acts';
import { QUEST_ICONS, renderQuestIcon } from '../../../src/ui/components/quest-icons';
import { calendarAt } from '../../../src/profile/quest-calendar';
import { questLineRow } from '../../../src/ui/components/quests';
import { QUEST_CATALOGUE, questDefinition } from '../../../src/profile/quest-catalogue';
import { eventForWeek } from '@wobble/shared/protocol';
import { QUEST_MATRIX, QUEST_EXTRA_STATES, QUEST_HELP_KINDS } from '../quest-contract';

const sources = [{ file: 'src/ui/components/quests.ts', symbol: 'mountQuestPanel / mountQuestList' }, { file: 'src/ui/screens/quests.ts', symbol: 'mountQuests / QUESTS_DEF' }];

const NOTE = 'Production quest component with local view/action ports. No activation, storage, clock or reward service is constructed.';

/** Weekly rows take gold and target from the quest catalogue, so the fixture follows the game's rewards. */
const weekly = (profile: string, typeId: QuestInstance['typeId'], slot: QuestInstance['slot']): QuestInstance => { const def = questDefinition(typeId)!; return instance(profile, typeId, slot, def.targets[0]!, def.gold); };
const instance = (profile: string, typeId: QuestInstance['typeId'], slot: QuestInstance['slot'], target: number, gold: number): QuestInstance => ({ id: `${profile}:${typeId}:${slot}`, typeId, slot, target, gold, progress: 0, distinct: [], params: {} });

function board(profile: string): QuestState {
  return { schemaVersion: 1, settlementSequence: 0, zone: 'Pacific/Auckland', daily: { key: '2026-11-14', kind: 'daily', catalogueVersion: 1, quests: [instance(profile, 'D02', 'A', 15, 5), instance(profile, 'D13', 'B', 2, 10), instance(profile, 'D10', 'C', 3, 15)] }, weekly: { key: '2026-11-09', kind: 'weekly', catalogueVersion: 1, quests: [weekly(profile, 'W09', 'R'), weekly(profile, 'W03', 'S'), weekly(profile, 'W04', 'T'), weekly(profile, 'W05', 'U'), weekly(profile, 'W07', 'V')] }, archived: [] };
}

/** The weekly event quest (#1586): event of UTC week 2026-11-23, which ends Monday 2026-11-30 00:00 UTC, before a Los Angeles week resets. */
const EVENT_WEEK = '2026-11-23';
const eventQuest = (): QuestInstance => ({ ...instance('p-ada', 'W15', 'V', 3, 150), params: { eventWeek: EVENT_WEEK, eventId: eventForWeek(EVENT_WEEK)!.eventId } });
/** Pinned clocks: 12 hours before the event ends, and six hours after it. */
const EVENT_NOW = { open: Date.UTC(2026, 10, 29, 12), ended: Date.UTC(2026, 10, 30, 6) };
const isEventPhase = (phase: string): boolean => phase.startsWith('event-') || phase === 'help-event';

/** Expected fixed fixture durations in the active locale, independent of the production formatter. */
function countdownLabel(phase: string): string {
  const hour = t('quests.unit.hour'), minute = t('quests.unit.minute');
  const time = phase.includes('weekly')
    ? phase.endsWith('-red') ? `10${hour} 30${minute}` : `6${t('quests.unit.day')} 10${hour} 55${minute}`
    : phase.endsWith('-red') ? `2${hour} 30${minute}` : `5${hour} 30${minute}`;
  return t(phase.includes('weekly') ? 'quests.weeklyReset' : 'quests.dailyReset', { time });
}

async function mount(fixture: FixtureContext, period: 'daily' | 'weekly', phase: string, mobile: boolean, screen?: 'home' | 'pause'): Promise<void> {
  const [{ mountQuestPanel }, { mountQuests }, model] = await Promise.all([import('../../../src/ui/components/quests'), import('../../../src/ui/screens/quests'), screenModel(fixture, { profile: !['no-profile', 'home-no-profile'].includes(phase), purist: ['purist', 'home-purist'].includes(phase), account: phase === 'home-nudge' ? 'signed-out' : undefined, nudgeDue: phase === 'home-nudge', openClaims: phase === 'home-badges', paused: screen === 'pause' || phase === 'participants' || phase === 'reset-archived' })]);
  const ctx = model.ctx;
  // #1346 slice 4: the server pays this profile's quests and cannot be reached; the screen only reads the mode.
  if (phase === 'claim-offline') ctx.economy = { shown: () => null, mode: () => 'offline' };
  if (isEventPhase(phase)) {
    period = 'weekly';
    (ctx as typeof ctx & { now?: () => number }).now = () => phase === 'event-ended' ? EVENT_NOW.ended : EVENT_NOW.open;
  }
  if (phase.startsWith('countdown-')) {
    // Pinned clock: hours left before the daily or weekly reset, so the normal and red states are fixed.
    const left = { 'countdown-daily': 5.5, 'countdown-daily-red': 2.5, 'countdown-weekly': 154 + 55 / 60, 'countdown-weekly-red': 10.5 }[phase]!;
    period = phase.includes('weekly') ? 'weekly' : 'daily';
    const reset = calendarAt(Date.UTC(2026, 10, 14, 12), 'Pacific/Auckland')[period === 'daily' ? 'nextDaily' : 'nextWeekly'];
    (ctx as typeof ctx & { now?: () => number }).now = () => reset - left * 3600000;
  }
  if (phase === 'home-long-name' && ctx.session.profile) ctx.session.profile.name = 'Alexandria von Volleyballstrand';
  const state = board('p-ada');
  const profileStates = new Map<string, QuestState>([['p-ada', state]]);
  const seed = (): void => {
    for (const p of [state.daily, state.weekly]) {
      for (const q of p.quests) {
        q.progress = phase === 'in-progress' ? Math.max(1, Math.floor(q.target / 2)) : ['claimable', 'claim-offline', 'complete-pending', 'credited', 'home-all-done', 'home-pending', 'help-completed'].includes(phase) ? q.target : 0;
        // A claimable quest (#1408) is finished without a receipt; every other finished fixture row is paid.
        delete q.receipt;
        if (q.progress === q.target && phase !== 'claimable' && phase !== 'claim-offline') {
          q.receipt = `quest:${q.id}`;
        }
      }
    }
    if (phase === 'home-claims') {
      // Two finished quests wait for their claim and one is paid: the badge counts the two claims, not the five open quests.
      for (const quest of [state.daily.quests[0], state.weekly.quests[0], state.daily.quests[1]]) quest.progress = quest.target;
      state.daily.quests[1].receipt = `quest:${state.daily.quests[1].id}`;
    }
    if (phase === 'home-badge') {
      for (const quest of [state.daily.quests[0], state.weekly.quests[0]]) {
        quest.progress = quest.target;
        quest.receipt = `quest:${quest.id}`;
      }
    }
  };
  seed();
  if (isEventPhase(phase)) {
    state.zone = 'America/Los_Angeles';
    const row = eventQuest();
    row.progress = phase === 'event-open' || phase === 'help-event' ? 0 : row.target;
    if (phase === 'event-credited') row.receipt = `quest:${row.id}`;
    state.weekly.quests = [row];
  }
  state.daily.quests[1].params = { rule: 'gravity', value: 1.4 };
  if (!isEventPhase(phase)) state.weekly.quests[0].params = { rule: 'gravity', value: 1.4 };
  if (phase.startsWith('help-') && phase !== 'help-event') {
    // One row per help case: a standard quest (mild Custom rules count, #1946), the Turbo quest (Custom rules never count), a bot quest, a Custom-rules quest and a credited quest.
    const kind = phase.slice(5) as typeof QUEST_HELP_KINDS[number];
    const row: QuestInstance = kind === 'bot' ? { ...instance('p-ada', 'D04', 'A', 1, 5), params: { botLevel: 1 } }
      : kind === 'custom' ? { ...instance('p-ada', 'D13', 'B', 2, 10), params: { rule: 'gravity', value: 1.4 } }
        : kind === 'turbo' ? instance('p-ada', 'D08', 'B', 1, 10)
        : kind === 'completed' ? instance('p-ada', 'D01', 'A', 1, 5) : instance('p-ada', 'D09', 'C', 2, 15);
    row.progress = kind === 'completed' ? row.target : 1;
    if (kind === 'completed') row.receipt = `quest:${row.id}`;
    state.daily.quests = [row];
  }
  if (phase === 'normal-names') {
    // The three everyday daily quests with the longest regular names; the diving mask gives the widest name in Polish, German and English (#1377).
    state.daily.quests = [instance('p-ada', 'D02', 'A', 20, 5), { ...instance('p-ada', 'D06', 'B', 1, 10), params: { item: 'divingmask:rot' } }, instance('p-ada', 'D11', 'C', 8, 15)];
    state.daily.quests[0].progress = 9;
  }
  if (phase === 'goal-updated') {
    Object.assign(state.daily.quests[1], { typeId: 'D08', goalUpdated: true, params: {}, progress: 1 });
  }
  if (phase === 'reset-archived') {
    state.archived.push({ ...state.daily, key: '2026-11-13' });
  }
  if (phase === 'participants') {
    const bo = { ...demoProfile(), id: 'p-bo', name: 'Bo' };
    ctx.session.profiles.push(bo);
    ctx.query.profileAt = i => i ? bo : ctx.session.profile;
    const other = structuredClone(state);
    for (const period of [other.daily, other.weekly]) {
      for (const q of period.quests) {
        q.id = q.id.replace('p-ada', 'p-bo');
      }
    }
    other.daily.quests[0].progress = 3;
    profileStates.set(bo.id, other);
  }
  let status: 'loading' | 'saving' | 'saved' | 'error' | 'unsupported' = ['complete-pending', 'home-pending'].includes(phase) ? 'saving' : phase === 'loading' ? 'loading' : phase === 'error-retry' ? 'error' : ['unsupported', 'home-unknown'].includes(phase) ? 'unsupported' : 'saved';
  const listeners = new Set<(event?: QuestEvent) => void>();
  ctx.quests = {
    view: id => ({ state: phase === 'loading' || ['loading', 'unsupported'].includes(status) ? null : profileStates.get(id) ?? state, status, pendingReceiptIds: (status === 'saving' && ['complete-pending', 'home-pending'].includes(phase) || phase === 'home-badge') ? (phase === 'home-badge' ? [state.daily.quests[0]] : [...state.daily.quests, ...state.weekly.quests]).flatMap(q => q.receipt ? [q.receipt] : []) : [] }),
    subscribe: listener => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    retry: async (id) => {
      fixture.emit({ name: 'quests.retry', value: id });
      status = 'saved';
      listeners.forEach(listener => listener());
    },
    refresh: async () => {
      fixture.emit({ name: 'quests.refresh' });
    },
    // The fixture pays at once (no save queue): the row turns credited and the credit event toasts, as after a real claim.
    claim: async (id, instanceId) => {
      fixture.emit({ name: 'quests.claim', value: instanceId });
      const current = profileStates.get(id) ?? state;
      const quest = [...current.daily.quests, ...current.weekly.quests].find(q => q.id === instanceId);
      if (!quest || quest.receipt || quest.progress < quest.target) return 0;
      quest.receipt = `quest:${quest.id}`;
      listeners.forEach(listener => listener({ kind: 'credit', profileId: id, gold: quest.gold, instanceIds: [quest.id], typeIds: [quest.typeId] }));
      return quest.gold;
    },
  };
  document.addEventListener('quest-fixture-saving', () => {
    status = 'saving';
    listeners.forEach(listener => listener());
  });
  document.addEventListener('quest-fixture-progress', () => {
    for (const current of profileStates.values()) {
      current.daily.quests[0].progress++;
    }
    listeners.forEach(listener => listener());
  });
  document.addEventListener('quest-fixture-saved', () => {
    status = 'saved';
    listeners.forEach(listener => listener());
  });
  // #1680: the badge atom puts the home entry into one colour state before its state frame reads it.
  document.addEventListener('quest-fixture-badge', event => {
    phase = (event as CustomEvent<string>).detail;
    seed();
    status = phase === 'home-pending' ? 'saving' : 'saved';
    listeners.forEach(listener => listener());
  });
  document.addEventListener('quest-fixture-credit', () => {
    listeners.forEach(listener => listener({ kind: 'credit', profileId: 'p-ada', gold: 5, instanceIds: ['fixture-credit'], typeIds: ['D02'] }));
  });
  document.addEventListener('quest-fixture-purist', () => {
    ctx.session.purist = true;
    listeners.forEach(listener => listener());
  });
  const surface = mountQuests(document.getElementById('cardwrap')!, ctx, from => ctx.home.to(from === 'pause' ? 'm-pause' : 'm-step1'));
  ctx.router.register(surface.def, surface.el);
  model.rerender(surface.render);
  document.addEventListener('quest-fixture-language', () => { void ctx.actions.setLanguage('en'); });
  ctx.actions.showQuests = (from, opener) => surface.open(from, opener);
  if (screen) {
    const handle = screen === 'home' ? (await import('../../../src/ui/screens/main-menu')).mountMainMenu(document.getElementById('menu')!, ctx) : (await import('../../../src/ui/screens/pause')).mountPause(document.getElementById('menu')!, ctx);
    ctx.router.register(handle.def, handle.el);
    ctx.router.show(handle.def.id);
    handle.render();
    if (screen === 'home' && ctx.session.profile) (await import('../../../src/ui/screens/profile')).updateProfileButton(ctx.session.profile, 1450);
    const { mountAppControls } = await import('../../../src/ui/components/app-controls');
    const toolbar = mountAppControls(document.body, ctx);
    const menuButton = document.getElementById('menubtn')!;
    menuButton.classList.toggle('hidden', screen === 'home');
    menuButton.classList.toggle('in-match', screen === 'pause');
    menuButton.classList.toggle('is-close', screen === 'pause');
    toolbar.update({ visible: true });
    if (screen === 'home') {
      const { createMenuBrand } = await import('../../../src/ui/components/menu-brand');
      createMenuBrand(document.getElementById('m-brand')!, document.getElementById('menu')!).show('m-step1');
    }
    return;
  }
  const root = document.createElement('section');
  root.className = 'cv';
  root.hidden = phase === 'purist';
  fixture.card.append(root);
  if (mobile || QUEST_EXTRA_STATES.includes(phase as typeof QUEST_EXTRA_STATES[number])) {
    root.innerHTML = '<button class="btn" id="quest-fixture-open">Quests</button>';
    const hostId = phase === 'participants' || phase === 'reset-archived' ? 'm-pause' : 'm-step1';
    root.id = hostId;
    ctx.router.register({ id: hostId, group: 'menu' }, root);
    const open = (): void => surface.open(phase === 'participants' || phase === 'reset-archived' ? 'pause' : 'menu', document.getElementById('quest-fixture-open')!, period);
    root.querySelector('button')!.addEventListener('click', open);
    open();
  }
  else {
    mountQuestPanel(root, ctx, { profileId: () => ctx.session.profile?.id ?? null, period });
  }
}

/** Every quest icon: real quest rows (production questLineRow), one quest type per goal unit, and the fallback by name. */
async function mountIcons(fixture: FixtureContext): Promise<void> {
  const root = document.createElement('section');
  root.className = 'cv';
  const rows = Object.keys(QUEST_ICONS).filter(name => name !== 'fallback').map(name => {
    const def = QUEST_CATALOGUE.find(d => d.metric === name)!;
    return questLineRow(instance('p-ada', def.id, def.slot, def.targets[0]!, def.gold), []);
  });
  root.innerHTML = `<ul class="quest-list quest-lines">${rows.join('')}</ul><div class="quest-main" data-fallback-icon>${renderQuestIcon('fallback')}<strong class="quest-name">fallback</strong></div>`;
  fixture.card.append(root);
}

/** One row per event state: its status, plus the deadline countdown while it is live and the "Ended" text once it is over. */
function eventExpectations(phase: string): LibraryCase['expectations'] {
  const status = phase.slice(6), row = `#m-quests-screen [data-quest-row="p-ada:W15:V"][data-quest-status="${status}"]`;
  const left = (): string => `12${t('quests.unit.hour')} 0${t('quests.unit.minute')}`;
  return status === 'open' ? [{ state: phase, selector: `${row} [data-quest-ends]`, text: () => t('quests.eventEnds', { time: left() }) }]
    : status === 'claimable' ? [{ state: phase, selector: `${row} button.ach-claim[data-quest-claim][aria-label]`, also: `${row} [data-quest-ends]` }]
      : status === 'credited' ? [{ state: phase, selector: `${row} svg.quest-check`, absent: `${row} [data-quest-ends]` }]
        : [{ state: phase, selector: `${row} .quest-gold`, text: () => t('quests.ended'), absent: `${row} [data-quest-claim]` }];
}

export const questCases: LibraryCase[] = [
  {
    ...decl('quests-saving-marks'), title: 'Quests · saving mark proposals', group: 'Controls', presentation: 'atom', cellHeight: 110,
    sources, owners: ['quests'], description: 'Three pending marks in canonical quest rows, side by side in the state grid. Clock is wired in the game pending the maintainer pick.', capabilities: NOTE,

    expectations: ['clock', 'hourglass', 'dots'].map(mark => ({ state: mark, selector: `[data-quest-row="${mark}"]`, also: `.quest-saving[data-saving-mark="${mark}"]` })),
    async mount(fixture) {
      const root = document.createElement('section'); root.className = 'cv';
      const q = { ...instance('p-ada', 'D02', 'A', 15, 5), progress: 15, receipt: 'proposal' };
      root.innerHTML = `<ul class="quest-list quest-lines">${(['clock', 'hourglass', 'dots'] as const).map(mark => questLineRow({ ...q, id: mark }, ['proposal'], mark)).join('')}</ul>`;
      fixture.card.append(root);
    },
  },
  { ...decl('quests-icons'), title: 'Quests · icons by goal unit', group: 'Controls', presentation: 'atom', cellHeight: 520, sources: [...sources, { file: 'src/ui/components/quest-icons.ts', symbol: 'QUEST_ICONS / questIcon' }], owners: ['quests'], description: 'One real quest row per goal unit, so each icon shows with its quest type, plus the fallback icon. Decoration only: hidden from screen readers.', capabilities: NOTE, expectations: Object.keys(QUEST_ICONS).map(name => ({ state: name, selector: `.quest-ico[data-quest-icon="${name}"][aria-hidden="true"] svg` })), mount: fixture => mountIcons(fixture) },

  ...['badge', 'claims', 'all-done', 'pending', 'no-profile', 'unknown', 'purist', 'long-name', 'nudge'].map((state): LibraryCase => ({
    ...decl(`quests-home-${state}`), title: `Quests · bottom-bar entry · ${state}`, group: 'Screens', sources: [...sources, { file: 'src/ui/screens/main-menu.ts', symbol: 'mountMainMenu' }], owners: ['m-step1'],
    description: NOTE, capabilities: NOTE,
    expectations: [{ state, selector: state === 'all-done' ? '#m-quests-badge svg.quest-check' : state === 'pending' ? '#m-quests-badge svg.quest-saving' : '#m-quests-badge', ...(state === 'badge' ? { text: '6' } : state === 'claims' ? { text: '2' } : ['all-done', 'pending'].includes(state) ? {} : ['long-name', 'nudge'].includes(state) ? { text: '8' } : { attribute: ['hidden', ''] as const }) }],
    mount: fixture => mount(fixture, 'daily', `home-${state}`, false, 'home'),
  })),

  {
    ...decl('home-menu-badges'), title: 'Home · quest and achievement badges by colour', group: 'Feedback', presentation: 'atom', cellHeight: 110,
    sources: [{ file: 'src/ui/screens/main-menu.ts', symbol: 'renderQuests / renderAchClaims' }, { file: 'src/styles/quests.css', symbol: '#m-quests-badge / #m-ach1-badge' }], owners: ['m-step1'],
    description: 'The real home entries, one state per frame (#1680): gold counts gold to collect, red counts open quests when nothing is collectable, the green check shows all quests paid, yellow marks quests still saving.', capabilities: NOTE,
    expectations: [...([['quests-gold', 'home-claims', '2'], ['quests-red', 'home-badge', '6'], ['quests-check', 'home-all-done', ''], ['quests-saving', 'home-pending', '']] as const).map(([state, phase, text]) => ({
      state, selector: `#m-quests-badge${state === 'quests-gold' ? '.gold' : state === 'quests-red' ? ':not([class])' : state === 'quests-check' ? '.done:has(svg.quest-check)' : '.saving:has(svg.quest-saving)'}`, ...(text ? { text } : {}),
      act: () => { document.dispatchEvent(new CustomEvent('quest-fixture-badge', { detail: phase })); },
    } satisfies StateExpectation)), { state: 'achievements-gold', selector: '#m-ach1-badge.gold:not([hidden])', text: '16' }],
    mount: fixture => mount(fixture, 'daily', 'home-badges', false, 'home'),
  },
  { ...decl('quests-home'), title: 'Quests · bottom-bar entry', group: 'Screens', sources: [...sources, { file: 'src/ui/screens/main-menu.ts', symbol: 'mountMainMenu' }], owners: ['m-step1'], description: NOTE, capabilities: NOTE, expectations: [{ state: 'entry', selector: '#m-quests:not([hidden])' }], mount: fixture => mount(fixture, 'daily', 'in-progress', false, 'home') },
  { ...decl('quests-pause'), title: 'Quests · pause opener and focus return', group: 'Screens', sources: [...sources, { file: 'src/ui/screens/pause.ts', symbol: 'mountPause' }], owners: ['m-pause'], description: NOTE, capabilities: NOTE, expectations: [{ state: 'entry', selector: '#p-quests:not([hidden])' }, { state: 'open', selector: '#m-quests-screen:not([hidden]) .quest-durable', act: () => click('#p-quests') }, { state: 'period-tabs', selector: '#m-quests-screen .tabrow[role=tablist]' }, { state: 'corner-close', selector: '#m-quests-screen > #quest-close.pclose' }, { state: 'closed', selector: '#p-quests', focused: true, absent: '#m-quests-screen:not([hidden])', act: () => click('#quest-close') }], mount: fixture => mount(fixture, 'daily', 'in-progress', true, 'pause') },
  ...QUEST_MATRIX.map(({ id, period, phase, size }): LibraryCase => ({
    ...decl(id), title: `Quests · ${period} · ${phase} · ${size}`, group: size === 'desktop' ? 'Controls' : 'Screens', presentation: size === 'desktop' ? 'atom' : 'composition', cellHeight: 520, sources, owners: size === 'desktop' ? ['quests'] : ['m-quests-screen'],
    description: NOTE, obligations: ['Fixture state proves presentation; application settlement and persistence are tested separately.', 'Layout follows the selected viewport: one 36px line on desktop, scaled 1.3 times at 1280px up to 1.6 times at 1920px (#1575; pick 1280×800, 1920×1080 or 2560×1440), progress under the name at 700px and below (390×844 shows the phone layout; quest-lines.spec.ts measures both).'], capabilities: NOTE,
    expectations: [{ state: phase, selector: `[data-quest-period="${period}"] [data-quest-row][data-quest-status="${phase}"]`, ...(phase === 'claimable' ? { also: 'button.ach-claim[data-quest-claim][aria-label]' } : size === 'mobile' ? { also: phase === 'credited' ? '.quest-line[data-quest-status="credited"] svg.quest-check[aria-hidden="true"]' : '.quest-line .quest-ico[aria-hidden="true"] svg' } : {}) }],
    mount: fixture => mount(fixture, period, phase, size === 'mobile'),
  })),
  ...QUEST_EXTRA_STATES.map((phase): LibraryCase => ({
    ...decl(`quests-${phase}`), title: `Quests · ${phase}`, group: 'Screens', sources, owners: ['m-quests-screen'], description: NOTE, capabilities: NOTE,
    obligations: ['Time and durable credit transitions belong to application-service tests.'],
    expectations: phase.startsWith('event-') ? eventExpectations(phase) : phase === 'purist' ? [{ state: phase, selector: '#m-quests-screen[hidden]', absent: '#m-quests-screen:not([hidden])' }]
      : phase === 'error-retry' ? [{ state: phase, selector: '[data-quest-retry]', act: () => {
          } }]
        : phase === 'participants' ? [{ state: phase, selector: '#quest-profile option[value="p-bo"]' }]
          : phase === 'reset-archived' ? [{ state: phase, selector: '#m-quests-screen .quest-previous' }]
            : phase === 'claim-offline' ? [{ state: phase, selector: '#m-quests-screen [data-quest-row][data-quest-status="claimable"] button.ach-claim[data-quest-claim]:disabled[title][aria-label]' }]
            : phase === 'custom-long' ? [{ state: phase, selector: '#m-quests-screen [data-quest-row] .quest-help .helpbtn' }]
              : phase === 'normal-names' ? [{ state: phase, selector: '#m-quests-screen [data-quest-row] .quest-name' }]
              : phase === 'goal-updated' ? [{ state: phase, selector: '#m-quests-screen .quest-updated' }]
                : phase.startsWith('countdown-') ? [{ state: phase, selector: `#m-quests-screen [data-quest-reset="${phase.includes('weekly') ? 'weekly' : 'daily'}"]${phase.endsWith('-red') ? '.quest-reset-urgent' : ':not(.quest-reset-urgent)'}`, text: () => countdownLabel(phase) }]
                : [{ state: phase, selector: `#m-quests-screen [data-quest-state="${phase}"]` }],
    mount: fixture => mount(fixture, 'daily', phase, true),
  })),
  ...QUEST_HELP_KINDS.map((kind): LibraryCase => {
    const panel = '[data-quest-row] .helppanel';
    const openPanel = (): void => { const button = document.querySelector<HTMLButtonElement>('[data-quest-row] .helpbtn'); if (button?.getAttribute('aria-expanded') !== 'true') button?.click(); };
    // The crossed modes and the Custom line differ per kind; each kind's open state names what its rules draw.
    const drawn = { event: `${panel}:not([hidden]) .hp-what`, standard: `${panel}:not([hidden]) .hp-cust .mode-icon`, turbo: `${panel}:not([hidden]) .hp-list li[data-mode="custom"] .mode-cross`, bot: `${panel}:not([hidden]) .hp-list li[data-mode="online"] .mode-cross`, custom: `${panel}:not([hidden]) .hp-cust .mode-icon`, completed: `${panel}:not([hidden]) .hp-list li[data-mode="bots"] .mode-cross` }[kind];
    return {
      ...decl(`quests-help-${kind}`), title: `Quests · help text · ${kind}`, group: 'Controls', presentation: 'atom', cellHeight: 420, sources, owners: ['quests'],
      description: `Quest row with its help button, closed and open, for a ${kind} quest. The tooltip is the shared mountRichHelpTip; the crossed modes come from questModeRules.`,
       obligations: ['Fixture state proves presentation; the rule derivation is pinned by the quest-modes unit test.'], capabilities: NOTE,
      expectations: [
        { state: 'closed', selector: `${panel}[hidden]`, also: '[data-quest-row] .helpbtn[aria-expanded="false"]' },
        { state: 'open', selector: drawn, also: '[data-quest-row] .helpbtn[aria-expanded="true"]', act: openPanel },
      ],
      mount: fixture => mount(fixture, kind === 'event' ? 'weekly' : 'daily', `help-${kind}`, false),
    };
  }),
];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = questCases;
