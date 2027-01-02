import { decl } from './quests.decl';
import { cloudOf } from '../cloud-fixture';
export { order } from './quests.decl';
import { t } from '../../../src/i18n';
import type { QuestInstance, QuestState } from '../../../src/config/quests';
import type { FixtureContext, LibraryCase, StateExpectation } from '../types';
import type { QuestEvent } from '../../../src/ui/contracts/quests';
import { economyPorts, screenModel, demoProfile } from '../screen-fixture';
import { click } from '../acts';
import { mountHomeMenu, showToolbar } from '../case-setup';
import { QUEST_ICONS, renderQuestIcon } from '../../../src/ui/components/quest-icons';
import { calendarAt } from '../../../src/profile/quest-calendar';
import { questLineRow } from '../../../src/ui/components/quests';
import { QUEST_CATALOGUE, periodBonus, questDefinition, rewardClaimable, rewardsOf, setReceipt } from '../../../src/profile/quest-catalogue';
import { eventForWeek } from '@wobble/shared/protocol';
import { QUEST_MATRIX, QUEST_EXTRA_STATES, QUEST_HELP_KINDS } from '../quest-contract';

const sources = [{ file: 'src/ui/components/quests.ts', symbol: 'mountQuestList' }, { file: 'src/ui/screens/quests.ts', symbol: 'mountQuests / QUESTS_DEF' }];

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
/** The phases whose rewards are paid but not saved yet. */
const isSaving = (phase: string): boolean => ['complete-pending', 'home-saving', 'bonus-pending', 'week-bonus-pending'].includes(phase);
/** The card of the day (`bonus-open`) and of the week (`week-bonus-open`). */
const isBonusPhase = (phase: string): boolean => /^(week-)?bonus-/.test(phase);
const bonusPeriod = (phase: string): 'daily' | 'weekly' => phase.startsWith('week-') ? 'weekly' : 'daily';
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
  const [{ mountQuestList }, { mountQuests }, model] = await Promise.all([import('../../../src/ui/components/quests'), import('../../../src/ui/screens/quests'), screenModel(fixture, { profile: !['no-profile', 'home-no-profile'].includes(phase), purist: ['purist', 'home-purist'].includes(phase), account: phase === 'home-nudge' ? 'signed-out' : undefined, nudgeDue: phase === 'home-nudge', openClaims: phase === 'goals-tabs', paused: screen === 'pause' || phase === 'participants' || phase === 'reset-archived' })]);
  const ctx = model.ctx;
  // #1346 slice 4: the server pays this profile's quests and cannot be reached; the screen only reads the mode.
  if (phase === 'claim-offline' || phase.endsWith('bonus-offline')) cloudOf(ctx).economy = economyPorts(ctx.session, { mode: () => 'offline' });
  if (isEventPhase(phase)) {
    period = 'weekly';
    (ctx as typeof ctx & { now?: () => number }).now = () => phase === 'event-ended' ? EVENT_NOW.ended : EVENT_NOW.open;
  }
  if (isBonusPhase(phase)) period = bonusPeriod(phase);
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
        q.progress = phase === 'in-progress' ? Math.max(1, Math.floor(q.target / 2)) : ['claimable', 'claim-offline', 'complete-pending', 'credited', 'help-completed'].includes(phase) ? q.target : 0;
        // A claimable quest (#1408) is finished without a receipt; every other finished fixture row is paid.
        delete q.receipt;
        if (q.progress === q.target && phase !== 'claimable' && phase !== 'claim-offline') {
          q.receipt = `quest:${q.id}`;
        }
      }
    }
    // The bonus of the day (#3256) or the week (#3320): all but one quest done, then all paid, with the bonus waiting, saving or paid.
    if (isBonusPhase(phase)) {
      state[bonusPeriod(phase)].quests.forEach((quest, i, all) => {
        quest.progress = phase.endsWith('bonus-open') && i === all.length - 1 ? 0 : quest.target;
        if (quest.progress === quest.target) quest.receipt = `quest:${quest.id}`;
      });
    }
    if (phase === 'goals-tabs') state.weekly.quests[1].progress = state.weekly.quests[1].target;
    if (['home-claims', 'home-long-name', 'home-nudge'].includes(phase)) {
      // Two finished quests wait for their claim and one is paid: Goals shows the coin.
      for (const quest of [state.daily.quests[0], state.weekly.quests[0], state.daily.quests[1]]) quest.progress = quest.target;
      state.daily.quests[1].receipt = `quest:${state.daily.quests[1].id}`;
    }
    if (phase === 'home-done' || phase === 'home-saving') {
      for (const quest of [...state.daily.quests, ...state.weekly.quests]) {
        quest.progress = quest.target;
        quest.receipt = `quest:${quest.id}`;
      }
    }
    if (phase === 'home-badge') {
      for (const quest of [state.daily.quests[0], state.weekly.quests[0]]) {
        quest.progress = quest.target;
        quest.receipt = `quest:${quest.id}`;
      }
    }
    for (const p of [state.daily, state.weekly]) {
      delete p.bonus;
      if (['complete-pending', 'credited', 'home-done', 'home-saving', 'help-completed'].includes(phase)
        || (isBonusPhase(phase) && bonusPeriod(phase) === p.kind && /-(pending|credited)$/.test(phase))) p.bonus = `quest:${periodBonus(p)!.id}`;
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
  // The longest custom mode goals (#3280): the setup row and choice.
  if (phase === 'custom-long') {
    Object.assign(state.daily.quests[0], { typeId: 'D17', params: { rule: 'speed', value: 1.5 } });
    Object.assign(state.daily.quests[2], { typeId: 'D16', params: { rule: 'ball', value: 1.6 } });
  }
  if (!isEventPhase(phase)) state.weekly.quests[0].params = { rule: 'gravity', value: 1.4 };
  if (phase.startsWith('help-') && phase !== 'help-event') {
    // One row per help case: a standard quest (mild Custom rules count, #1946), a points quest (each Custom match counts, #2587), a bot quest, a Custom-rules quest, a credited quest and the four about the Bonus Run (#3100).
    const kind = phase.slice(5) as typeof QUEST_HELP_KINDS[number];
    const row: QuestInstance = kind === 'bot' ? { ...instance('p-ada', 'D04', 'A', 1, 5), params: { botLevel: 1 } }
      : kind === 'points' ? instance('p-ada', 'D02', 'A', 15, 5)
      : kind === 'custom' ? { ...instance('p-ada', 'D13', 'B', 2, 10), params: { rule: 'gravity', value: 1.4 } }
        : kind === 'run' ? instance('p-ada', 'D19', 'A', 1, 5) : kind === 'run-wins' ? instance('p-ada', 'D20', 'C', 1, 15)
        : kind === 'run-week' ? instance('p-ada', 'W16', 'R', 4, 100) : kind === 'run-week-wins' ? instance('p-ada', 'W17', 'V', 2, 150)
        : kind === 'completed' ? instance('p-ada', 'D01', 'A', 1, 5) : instance('p-ada', 'D09', 'C', 2, 15);
    row.progress = kind === 'completed' ? row.target : kind === 'run' || kind === 'run-wins' ? 0 : 1;
    if (kind === 'completed') row.receipt = `quest:${row.id}`;
    state[row.typeId.startsWith('W') ? 'weekly' : 'daily'].quests = [row];
  }
  if (phase === 'normal-names') {
    // The three everyday daily quests with the longest regular names; the diving mask (a wear quest names the base item, #2490) gives the widest name in Polish, German and English (#1377).
    state.daily.quests = [instance('p-ada', 'D02', 'A', 20, 5), { ...instance('p-ada', 'D06', 'B', 1, 10), params: { item: 'divingmask' } }, instance('p-ada', 'D11', 'C', 8, 15)];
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
    ctx.session.stats[bo.id] = structuredClone(ctx.session.stats['p-ada']!);   // every profile of the game has stats (#3162)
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
  let status: 'loading' | 'saving' | 'saved' | 'error' | 'unsupported' = isSaving(phase) ? 'saving' : phase === 'loading' ? 'loading' : phase === 'error-retry' ? 'error' : phase === 'unsupported' ? 'unsupported' : 'saved';
  const listeners = new Set<(event?: QuestEvent) => void>();
  ctx.quests = {
    view: id => ({ state: phase === 'loading' || ['loading', 'unsupported'].includes(status) ? null : profileStates.get(id) ?? state, status, pendingReceiptIds: status === 'saving' && isSaving(phase) ? [state.daily, state.weekly].flatMap(rewardsOf).flatMap(r => r.receipt ?? []) : [] }),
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
      const lists = [current.daily, current.weekly], reward = lists.flatMap(rewardsOf).find(r => r.id === instanceId);
      if (!reward || !rewardClaimable(reward, 0)) return 0;
      setReceipt(lists, instanceId, `quest:${instanceId}`);
      listeners.forEach(listener => listener({ kind: 'credit', profileId: id, gold: reward.gold, instanceIds: [instanceId], typeIds: 'typeId' in reward ? [reward.typeId] : [] }));
      return reward.gold;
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
  // #3176: the badge atom gives the home entry one mark before its state frame reads it.
  document.addEventListener('quest-fixture-badge', event => {
    phase = (event as CustomEvent<string>).detail;
    seed();
    status = isSaving(phase) ? 'saving' : 'saved';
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
    const handle = screen === 'home' ? mountHomeMenu(ctx) : (await import('../../../src/ui/screens/pause')).mountPause(document.getElementById('menu')!, ctx);
    if (screen !== 'home') ctx.router.register(handle.def, handle.el);
    ctx.router.show(handle.def.id);
    handle.render();
    if (screen === 'home' && ctx.session.profile) (await import('../../../src/ui/screens/profile')).updateProfileButton(ctx.session.profile, 1450);
    // The toolbar only moves #menubtn into itself, so the classes may be set before it mounts.
    const menuButton = document.getElementById('menubtn')!;
    menuButton.classList.toggle('hidden', screen === 'home');
    menuButton.classList.toggle('in-match', screen === 'pause');
    menuButton.classList.toggle('is-close', screen === 'pause');
    showToolbar(ctx);
    if (screen === 'home') {
      const { createMenuBrand } = await import('../../../src/ui/components/menu-brand');
      createMenuBrand(document.getElementById('m-brand')!, document.getElementById('menu')!).show('m-step1');
    }
    return;
  }
  const root = document.createElement('section');
  root.className = 'cv menu-style';
  root.hidden = phase === 'purist';
  fixture.card.append(root);
  if (mobile || QUEST_EXTRA_STATES.includes(phase as typeof QUEST_EXTRA_STATES[number])) {
    root.innerHTML = '<button class="btn" id="quest-fixture-open">Quests</button>';
    const hostId = phase === 'participants' || phase === 'reset-archived' ? 'm-pause' : 'm-step1';
    root.id = hostId;
    ctx.router.register({ id: hostId, group: 'menu' }, root);
    const open = (): void => surface.open(phase === 'participants' || phase === 'reset-archived' ? 'pause' : 'menu', document.getElementById('quest-fixture-open')!, phase === 'goals-tabs' ? undefined : period);
    root.querySelector('button')!.addEventListener('click', open);
    open();
  }
  else {
    const list = mountQuestList(root, ctx, { profileId: () => ctx.session.profile?.id ?? null, period });
    ctx.quests?.subscribe(list.render);
    list.render();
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
  root.innerHTML = `<ul class="quest-list quest-lines menu-card">${rows.join('')}</ul><div class="quest-main" data-fallback-icon>${renderQuestIcon('fallback')}<strong class="quest-name">fallback</strong></div>`;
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

/** The card under the quests of the day (#3256) and of the week (#3320) in each phase of its bonus. */
function bonusExpectations(state: string): StateExpectation[] {
  const phase = state.replace('week-', '');
  const status = { 'bonus-open': 'open', 'bonus-claimable': 'claimable', 'bonus-pending': 'complete-pending', 'bonus-credited': 'credited', 'bonus-offline': 'claimable' }[phase]!;
  const card = `#m-quests-screen [data-quest-period="${bonusPeriod(state)}"] ~ .quest-sum[data-bonus-status="${status}"]`;
  return phase === 'bonus-claimable' ? [{ state, selector: `${card} button.ach-claim[data-quest-claim][aria-label]:enabled` }]
    : phase === 'bonus-offline' ? [{ state, selector: `${card} button.ach-claim[data-quest-claim]:disabled[title][aria-label]` }]
      : phase === 'bonus-open' ? [{ state, selector: `${card} .quest-bonus`, text: () => t('quests.bonus', { n: bonusPeriod(state) === 'daily' ? 30 : 200 }), absent: `${card} button` }]
        : [{ state, selector: `${card} .quest-bonus ${phase === 'bonus-pending' ? 'svg.quest-saving' : 'svg.quest-check'}`, absent: `${card} button` }];
}

/** The mark on the Goals entry (#3176) as a selector, and the number of a yellow mark. */
const GOALS_MARKS = {
  coin: { selector: '#m-quests[aria-label] #m-quests-badge.gold:not([hidden]) svg.gold-icon' },
  number: { selector: '#m-quests[aria-label] #m-quests-badge.open:not([hidden])', text: '6' },
  check: { selector: '#m-quests[aria-label] #m-quests-badge.done:not([hidden]) svg.quest-check' },
  saving: { selector: '#m-quests[aria-label] #m-quests-badge.saving:not([hidden]) svg.quest-saving' },
};
const homeMark = (state: string): Pick<StateExpectation, 'selector' | 'text'> => state === 'badge' ? GOALS_MARKS.number : state === 'done' ? GOALS_MARKS.check
  : state === 'saving' ? GOALS_MARKS.saving : ['no-profile', 'purist'].includes(state) ? { selector: '#m-quests-badge[hidden]' } : GOALS_MARKS.coin;

const questCases: LibraryCase[] = [
  { ...decl('quests-icons'), title: 'Quests · icons by goal unit', group: 'Controls', presentation: 'atom', cellHeight: 520, sources: [...sources, { file: 'src/ui/components/quest-icons.ts', symbol: 'QUEST_ICONS / questIcon' }], owners: ['quests'], description: 'One real quest row per goal unit, so each icon shows with its quest type, plus the fallback icon. Decoration only: hidden from screen readers.', capabilities: NOTE, expectations: Object.keys(QUEST_ICONS).map(name => ({ state: name, selector: `.quest-ico[data-quest-icon="${name}"][aria-hidden="true"] svg` })), mount: fixture => mountIcons(fixture) },

  ...['badge', 'claims', 'done', 'saving', 'no-profile', 'purist', 'long-name', 'nudge'].map((state): LibraryCase => ({
    ...decl(`quests-home-${state}`), title: `Goals · bottom-bar entry · ${state}`, group: 'Screens', sources: [...sources, { file: 'src/ui/screens/main-menu.ts', symbol: 'mountMainMenu' }], owners: ['m-step1'],
    description: NOTE, capabilities: NOTE,
    expectations: [{ state, ...homeMark(state) }],
    mount: fixture => mount(fixture, 'daily', `home-${state}`, false, 'home'),
  })),

  {
    ...decl('home-menu-badges'), title: 'Home · the mark on Goals', group: 'Feedback', presentation: 'atom', cellHeight: 110,
    sources: [{ file: 'src/ui/screens/main-menu.ts', symbol: 'renderGoals' }, { file: 'src/ui/components/goal-claims.ts', symbol: 'goalsMark' }, { file: 'src/styles/quests.css', symbol: '#m-quests-badge' }], owners: ['m-step1'],
    description: 'The real Goals entry (#3176) with its one mark: a coin while a quest or an achievement has gold to collect, else a yellow number for the open quests, else a clock while the last reward saves, else a green check. The full home screen with each mark: quests-home-claims, quests-home-badge, quests-home-saving and quests-home-done.', capabilities: NOTE,
    expectations: ([['goals-coin', 'home-claims', 'coin'], ['goals-number', 'home-badge', 'number'], ['goals-check', 'home-done', 'check'], ['goals-saving', 'home-saving', 'saving']] as const).map(([state, phase, mark]) => ({
      state, ...GOALS_MARKS[mark], act: () => { document.dispatchEvent(new CustomEvent('quest-fixture-badge', { detail: phase })); },
    } satisfies StateExpectation)),
    mount: fixture => mount(fixture, 'daily', 'home-claims', false, 'home'),
  },
  {
    ...decl('goals-tabs'), title: 'Goals · tabs with the gold to collect', group: 'Screens', sources: [...sources, { file: 'src/ui/components/goal-claims.ts', symbol: 'goalClaims / openingTab' }, { file: 'src/ui/components/achievement-list.ts', symbol: 'mountAchievementList' }], owners: ['m-quests-screen'],
    description: 'Goals (#3085) has three tabs in one row. A gold number says how many entries of a tab have gold to collect. It opens on the first tab with a number, here This week, else on Today. The panel stays in place when the tab changes.', capabilities: NOTE,
    expectations: [
      { state: 'opens-on-gold', selector: '#goals-tab-weekly[aria-selected="true"][aria-label] .tab-count', text: '1', absent: '#goals-tab-daily .tab-count' },
      { state: 'achievements', selector: '#goals-ach:not([hidden]) .achr.claimable', also: '#goals-tab-ach[aria-selected="true"] .tab-count', absent: '#quest-content:not([hidden])', act: () => click('#goals-tab-ach') },
      { state: 'today', selector: '#goals-tab-daily[aria-selected="true"]', also: '#quest-content [data-quest-period="daily"]', absent: '#goals-ach:not([hidden])', act: () => click('#goals-tab-daily') },
      { state: 'today', selector: '#goals-foot #quest-play:not([hidden])', also: '#quest-content .quest-sum-pic canvas.beach-back[data-ready]' },
    ],
    mount: fixture => mount(fixture, 'daily', 'goals-tabs', true),
  },
  { ...decl('quests-home'), title: 'Goals · bottom-bar entry', group: 'Screens', sources: [...sources, { file: 'src/ui/screens/main-menu.ts', symbol: 'mountMainMenu' }], owners: ['m-step1'], description: NOTE, capabilities: NOTE, expectations: [{ state: 'entry', selector: '#m-quests:not([hidden])' }], mount: fixture => mount(fixture, 'daily', 'in-progress', false, 'home') },
  { ...decl('quests-pause'), title: 'Quests · pause opener and focus return', group: 'Screens', sources: [...sources, { file: 'src/ui/screens/pause.ts', symbol: 'mountPause' }], owners: ['m-pause'], description: NOTE, capabilities: NOTE, expectations: [{ state: 'entry', selector: '#p-quests:not([hidden])' }, { state: 'open', selector: '#m-quests-screen:not([hidden]) .quest-durable', act: () => click('#p-quests') }, { state: 'period-tabs', selector: '#m-quests-screen > .tab-head #goals-tabs[role=tablist]' }, { state: 'corner-close', selector: '#m-quests-screen > #quest-close.pclose' }, { state: 'closed', selector: '#p-quests', focused: true, absent: '#m-quests-screen:not([hidden])', act: () => click('#quest-close') }], mount: fixture => mount(fixture, 'daily', 'in-progress', true, 'pause') },
  ...QUEST_MATRIX.map(({ id, period, phase, size }): LibraryCase => ({
    ...decl(id), title: `Quests · ${period} · ${phase} · ${size}`, group: 'Screens', presentation: 'composition', cellHeight: 520, sources, owners: ['m-quests-screen'],
    description: NOTE, obligations: ['Fixture state proves presentation; application settlement and persistence are tested separately.', 'Layout follows the selected viewport: one 76px row on desktop, a finished row lower, times the menu factor (#2725; pick 1280×800, 1920×1080 or 2560×1440); a narrow card (390×844) takes smaller sizes; quest-lines.spec.ts measures both.'], capabilities: NOTE,
    expectations: [{ state: phase, selector: `[data-quest-period="${period}"] [data-quest-row][data-quest-status="${phase}"]`, ...(phase === 'claimable' ? { also: 'button.ach-claim[data-quest-claim][aria-label]' } : { also: phase === 'credited' ? '.quest-line[data-quest-status="credited"] svg.quest-check[aria-hidden="true"]' : phase === 'complete-pending' ? '.quest-line[data-quest-status="complete-pending"] svg.quest-saving[aria-hidden="true"]' : '.quest-line .quest-ico[aria-hidden="true"] svg' }) }],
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
            : isBonusPhase(phase) ? bonusExpectations(phase)
            : phase === 'claim-offline' ? [{ state: phase, selector: '#m-quests-screen [data-quest-row][data-quest-status="claimable"] button.ach-claim[data-quest-claim]:disabled[title][aria-label]' }]
            : phase === 'custom-long' ? [{ state: phase, selector: '#m-quests-screen [data-quest-row] .quest-hit[aria-expanded="false"]' }]
              : phase === 'normal-names' ? [{ state: phase, selector: '#m-quests-screen [data-quest-row] .quest-name' },
                { state: phase, selector: '#m-quests-screen [data-quest-row] .quest-hit[data-quest-wear]~button.quest-info[aria-expanded="false"]' }]
              : phase === 'goal-updated' ? [{ state: phase, selector: '#m-quests-screen .quest-updated' }]
                : phase.startsWith('countdown-') ? [{ state: phase, selector: `#m-quests-screen [data-quest-reset="${phase.includes('weekly') ? 'weekly' : 'daily'}"]${phase.endsWith('-red') ? '.quest-reset-urgent' : ':not(.quest-reset-urgent)'}`, text: () => countdownLabel(phase) }]
                : [{ state: phase, selector: `#m-quests-screen [data-quest-state="${phase}"]` }],
    mount: fixture => mount(fixture, 'daily', phase, true),
  })),
  ...QUEST_HELP_KINDS.map((kind): LibraryCase => {
    const panel = '[data-quest-row] .quest-more';
    const openPanel = (): void => { const button = document.querySelector<HTMLButtonElement>('[data-quest-row] .quest-hit'); if (button?.getAttribute('aria-expanded') !== 'true') button?.click(); };
    // The crossed modes and the Custom line differ per kind; each kind's open state names what its rules draw.
    const what = `${panel}:not([hidden]) .hp-what`;
    const drawn = { event: what, run: what, 'run-wins': what, 'run-week': what, 'run-week-wins': what, standard: `${panel}:not([hidden]) .hp-cust .mode-icon`, points: `${panel}:not([hidden]) .hp-cust`, bot: `${panel}:not([hidden]) .hp-list li[data-mode="online"] .mode-cross`, custom: `${panel}:not([hidden]) .hp-cust .mode-icon`, completed: `${panel}:not([hidden]) .hp-list li[data-mode="bots"] .mode-cross` }[kind];
    return {
      ...decl(`quests-help-${kind}`), title: `Quests · help text · ${kind}`, group: 'Controls', presentation: 'atom', cellHeight: 420, sources, owners: ['quests'],
      description: `Quest row with its help, closed and open inside the row, for a ${kind} quest. A tap on the row toggles it; the crossed modes come from questModeRules.`,
       obligations: ['Fixture state proves presentation; the rule derivation is pinned by the quest-modes unit test.'], capabilities: NOTE,
      expectations: [
        { state: 'closed', selector: `${panel}[hidden]`, also: '[data-quest-row] .quest-hit[aria-expanded="false"]' },
        { state: 'open', selector: drawn, ...(kind === 'points' ? { text: () => t('quests.help.customAny'), absent: `${panel} .hp-list li[data-mode="custom"]` } : {}), also: '[data-quest-row] .quest-hit[aria-expanded="true"]', act: openPanel },
      ],
      mount: fixture => mount(fixture, kind === 'event' || kind.startsWith('run-week') ? 'weekly' : 'daily', `help-${kind}`, false),
    };
  }),
];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = questCases;
