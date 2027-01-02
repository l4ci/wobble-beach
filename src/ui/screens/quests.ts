import type { UiActions } from '../contracts/actions';
import type { Profile } from '../../config/types';
import type { QuestPorts } from '../components/quests';
import type { HomeReturn, ScreenRouter } from '../router';
import type { ScreenHandle } from './types';
import { closeButton, closeLabel } from '../components/close-button';
import { insertCard, setCardTitle } from './types';
import { mountQuestList } from '../components/quests';
import { ACHIEVEMENT_CLAIM_ALL_HTML, ACHIEVEMENT_LIST_HTML, mountAchievementList, type AchievementListPorts } from '../components/achievement-list';
import { GOALS_TABS, goalClaims, openingTab, type GoalClaims, type GoalsTab } from '../components/goal-claims';
import { tabHead } from '../components/setting-card';
import { tabRow } from '../components/tab-row';
import { applyI18n } from '../i18n-dom';
import { refreshToasts, toast } from '../components/toast';
import { questIconName } from '../components/quest-icons';
import { $, esc } from '../dom';
import { t } from '../../i18n';
import { QUESTS_DEF } from './defs';

const TAB_LABELS = { daily: 'quests.daily', weekly: 'quests.weekly', ach: 'screens.profile.tabAch' } as const satisfies Record<GoalsTab, string>;
const HTML = `<div id="m-quests-screen" class="cv menu-style" hidden>
      ${tabHead('goals-tabs')}
      <div id="quest-participants"></div>
      <div id="quest-content" role="tabpanel"></div>
      <div id="goals-ach" role="tabpanel" aria-labelledby="goals-tab-ach" hidden>
        ${ACHIEVEMENT_LIST_HTML}
      </div>
      <div class="actions" id="goals-foot">
        <button type="button" class="btn primary" id="quest-play" data-i18n="quests.playNow"></button>
        ${ACHIEVEMENT_CLAIM_ALL_HTML}
      </div>
      ${closeButton('quest-close', 'screens.common.close')}
    </div>`;

export { QUESTS_DEF } from './defs';
export type QuestsFrom = 'menu' | 'pause';
export interface QuestsHandle extends ScreenHandle {
  /** Without `tab` Goals opens on the first tab with gold to collect, else on Today. */
  /** `returning` marks a route back: after the wardrobe, the tab and the quest from before get the focus (#3313). */
  open(from: QuestsFrom, opener: HTMLElement, tab?: GoalsTab, returning?: boolean): void;
  close(): void;
  /** Cleanup when a route or match transition hides this screen. Does not navigate or focus. */
  leave(): void;
  /** Focus on the control that opened Goals last, for a route back; on `entry` when that control is gone or hidden (#3083). */
  focusOpener(entry: HTMLElement): void;
}
export interface QuestsPorts extends QuestPorts, AchievementListPorts { session: QuestPorts['session'] & AchievementListPorts['session']; query: QuestPorts['query']; cloud?: QuestPorts['cloud']; router: Pick<ScreenRouter, 'show'>; home: Pick<HomeReturn, 'title' | 'to'>; actions?: Pick<UiActions, 'openWardrobe'> }

/** Goals (#3085): the quests of today and of this week, and the achievements, on three tabs. Its own route returns to the menu or pause entry that opened it. */
export function mountQuests(root: HTMLElement, ctx: QuestsPorts, back: (from: QuestsFrom) => void): QuestsHandle {
  const el = insertCard(root, QUESTS_DEF.id, HTML);
  const participants = $('quest-participants');
  let active = false;
  let origin: HTMLElement | null = null, last: HTMLElement | null = null;
  let from: QuestsFrom = 'menu';
  let selectedId: string | null = null;
  /** The quest whose tap opened the wardrobe (#3313). */
  let wearing: { id: string; tab: GoalsTab } | null = null;
  const list = mountQuestList($('quest-content'), ctx, {
    profileId: () => selectedId,
    // The wardrobe's Back steps back through the history, which opens Goals again.
    wear: ctx.actions && ((q, wear) => { wearing = { id: q.id, tab }; ctx.actions!.openWardrobe(wear); }),
    get pause() { return from === 'pause'; },
  });
  let tab: GoalsTab = 'daily';
  /** The achievements start a new opening when their tab is first shown, not when Goals opens: the reset drops the tiers the numbers read. */
  let achievementsOpened = false;
  const selected = (): Profile | null => profiles().find(p => p.id === selectedId) ?? null;
  const achievements = mountAchievementList(ctx, { profile: selected, pause: () => from === 'pause', activeId: () => ctx.session.profile?.id ?? null, repaint: () => render() });
  // A reply lands, possibly read for the home screen: repaint the open screen.
  ctx.achievementRewards?.subscribe(() => render());

  /** The shared tab row. A tab with gold to collect shows how many, with a coin; its accessible name says so in words. */
  function renderTabs(claims: GoalClaims): void {
    const row = $('goals-tabs');
    tabRow(row, GOALS_TABS.map(id => ({ id, label: t(TAB_LABELS[id]), count: claims[id], gold: true, controls: id === 'ach' ? 'goals-ach' : 'quest-content', elId: `goals-tab-${id}` })), tab, id => { tab = id as GoalsTab; render(); });
    row.setAttribute('aria-label', t('quests.title'));
    for (const id of GOALS_TABS) {
      const button = $(`goals-tab-${id}`), n = claims[id];
      if (n === 0) button.removeAttribute('aria-label');
      else button.setAttribute('aria-label', `${t(TAB_LABELS[id])} · ${t('quests.claimCount', { n })}`);
    }
  }

  function profiles(): Profile[] {
    const choices = from === 'menu' ? [ctx.session.profile] : [ctx.query.profileAt(0), ctx.query.profileAt(1)];
    const found = choices.filter((p): p is Profile => !!p).filter((p, i, all) => all.findIndex(other => other.id === p.id) === i);
    // A bot-vs-bot match seats no profile; Quests then show the active profile instead of "no profile".
    return found.length || !ctx.session.profile ? found : [ctx.session.profile];
  }
  function leave(): void {
    if (!active) return;
    active = false;
    origin = null;
    from = 'menu';
    selectedId = null;
    tab = 'daily';
    ctx.home.title();
  }
  function close(): void {
    if (!active || el.hidden) return;
    const returnFrom = from, returnOrigin = origin;
    // The router hides the card, so the panel still sees it open when the change starts and can play the close (#1116).
    leave();
    back(returnFrom);
    el.hidden = true;
    if (returnOrigin?.isConnected) returnOrigin.focus();
  }
  function render(): void {
    if (!ctx.query.features.quests) {
      close();
      refreshToasts();
      return;
    }
    if (!active || el.hidden) return;
    const choices = profiles();
    if (!choices.some(p => p.id === selectedId)) selectedId = choices[0]?.id ?? null;
    const html = choices.length > 1 ? `<label class="quest-profile-label" for="quest-profile">${esc(t('quests.profile'))}</label><select id="quest-profile">${choices.map(p => `<option value="${esc(p.id)}"${p.id === selectedId ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select>` : '';
    if (participants.innerHTML !== html) {
      const focused = participants.contains(document.activeElement);
      participants.innerHTML = html;
      if (focused) participants.querySelector<HTMLElement>('select')?.focus();
    }
    setCardTitle(t('quests.title'));
    const closeLabelText = t('screens.common.close');
    const closeText = closeLabel($('quest-close'));
    if (closeText.textContent !== closeLabelText) closeText.textContent = closeLabelText;
    renderTabs(goalClaims(ctx, selected(), from === 'pause'));
    $('goals-ach').hidden = tab !== 'ach';
    if (tab === 'ach') {
      $('quest-content').hidden = true;
      if (!achievementsOpened) { achievementsOpened = true; achievements.reset(); }
      achievements.render();
    } else {
      $('quest-content').setAttribute('aria-labelledby', `goals-tab-${tab}`);
      list.setPeriod(tab);
      list.render();
      $('pf-claimall').hidden = true;
    }
    // "Play now" leads to the Play panel, which a paused match has no way to; the footer goes when it holds no button.
    $('quest-play').hidden = tab === 'ach' || from === 'pause';
    $('goals-foot').hidden = $('quest-play').hidden && $('pf-claimall').hidden;
  }
  $('quest-close').addEventListener('click', close);
  $('quest-play').addEventListener('click', () => {
    if (from === 'pause') return;
    leave();
    ctx.home.to('m-sub');
  });
  participants.addEventListener('change', event => {
    selectedId = (event.target as HTMLSelectElement).value;
    achievementsOpened = false;
    render();
  });
  const announced = new Set<string>();
  let claims: Promise<unknown> = Promise.resolve();
  ctx.quests?.subscribe(event => {
    render();
    if (!event) return;
    const key = `${event.kind}:${event.profileId}:${[...event.instanceIds].sort().join(',')}`;
    if (announced.has(key)) return;
    announced.add(key);
    if (ctx.query.features.quests) {
      // A finished quest says its gold waits for the claim; the claim confirms the gold paid (#1408).
      const message = t(event.kind === 'ready' ? 'quests.ready' : 'quests.claimed', { n: event.gold });
      // The icon of the quest itself (#1715); several quests finished together show the first one's.
      const [first] = event.typeIds;
      // The toast's own button claims the gold where the toast shows, the result board included (#2162). Closing the toast claims nothing (#2646); the paid toast only closes.
      // One claim after another: the server takes one command per profile at a time. A failed save shows as status 'error'.
      const claim = event.kind === 'ready' ? () => {
        for (const id of event.instanceIds) claims = claims.then(() => ctx.quests?.claim(event.profileId, id)).catch(() => {});
      } : undefined;
      toast({ gain: `quest:${first ? questIconName(first) : 'fallback'}`, title: message, sub: '', show: () => ctx.query.features.quests, action: claim && { label: t('screens.common.noticeClaim'), run: claim }, sound: event.kind === 'credit' ? 'gold' : 'quest', merge: { kind: `${event.kind === 'credit' ? 'gold-credit' : 'quest-ready'}:${event.profileId}`, amount: event.gold, title: n => t(event.kind === 'ready' ? 'quests.ready' : 'quests.claimed', { n }) } });
    }
  });
  applyI18n(el);
  return {
    el, def: QUESTS_DEF, render, close, leave,
    focusOpener(entry) {
      last?.focus();
      if (!last || document.activeElement !== last) entry.focus();
    },
    open(nextFrom, opener, nextTab, returning) {
      if (!ctx.query.features.quests) return;
      active = true;
      origin = last = opener; from = nextFrom; selectedId = profiles()[0]?.id ?? null;
      ctx.router.show(QUESTS_DEF.id);
      achievementsOpened = false;
      list.closeHelp();
      const came = returning ? wearing : null;
      wearing = null;
      tab = nextTab ?? came?.tab ?? openingTab(goalClaims(ctx, selected(), from === 'pause'));
      render();
      // A quest finished meanwhile is no link any more: its row's next button takes the focus.
      const initial = (came && el.querySelector<HTMLElement>(`[data-quest-row="${CSS.escape(came.id)}"] :is([data-quest-wear],[data-quest-claim],[data-quest-toggle])`))
        ?? el.querySelector<HTMLElement>('#quest-profile')
        ?? el.querySelector<HTMLElement>('[role=tab][aria-selected=true]')
        ?? el.querySelector<HTMLElement>('[data-quest-retry],#quest-close');
      initial?.focus();
    },
  };
}
