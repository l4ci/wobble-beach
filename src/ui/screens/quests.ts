import type { Profile } from '../../config/types';
import type { QuestPorts } from '../components/quests';
import type { ScreenDef, ScreenRouter } from '../router';
import type { ScreenHandle } from './types';
import { insertCard } from './types';
import { mountQuestList } from '../components/quests';
import { toast } from '../components/toast';
import { $, esc } from '../dom';
import { onLangChange, t } from '../../i18n';

const HTML = `<div id="m-quests-screen" class="cv" hidden>
      <div id="quest-participants"></div>
      <div id="quest-content"></div>
      <div class="actions">
        <button id="quest-close" class="primary" data-i18n="screens.common.close"></button>
      </div>
    </div>`;

export const QUESTS_DEF: ScreenDef = { id: 'm-quests-screen', group: 'menu', primary: 'quest-close' };
export type QuestsFrom = 'menu' | 'pause';
export interface QuestsHandle extends ScreenHandle {
  open(from: QuestsFrom, opener: HTMLElement, period?: 'daily' | 'weekly'): void;
  close(): void;
}
export interface QuestsPorts extends QuestPorts { router: Pick<ScreenRouter, 'show'> }

/** The same card/title/footer topology as Stats. Opening this view keeps its existing menu or pause route. */
export function mountQuests(root: HTMLElement, ctx: QuestsPorts, back: (from: QuestsFrom) => void): QuestsHandle {
  const el = insertCard(root, QUESTS_DEF.id, HTML);
  const participants = $('quest-participants');
  let origin: HTMLElement | null = null;
  let from: QuestsFrom = 'menu';
  let selectedId: string | null = null;
  let previousTitle = '';
  const noticeTexts = new Set<string>();
  const list = mountQuestList($('quest-content'), ctx, {
    profileId: () => selectedId,
    get pause() { return from === 'pause'; },
  });

  function profiles(): Profile[] {
    const choices = from === 'menu' ? [ctx.session.profile] : [ctx.query.profileAt(0), ctx.query.profileAt(1)];
    return choices.filter((p): p is Profile => !!p).filter((p, i, all) => all.findIndex(other => other.id === p.id) === i);
  }
  function close(): void {
    if (el.hidden) return;
    el.hidden = true;
    $('m-title').textContent = previousTitle;
    back(from);
    if (origin?.isConnected) origin.focus();
  }
  function render(): void {
    if (!ctx.query.features.quests) {
      close();
      const notice = document.getElementById('toast');
      if (notice && [...noticeTexts].some(message => notice.textContent?.includes(message))) notice.classList.remove('show');
      return;
    }
    if (el.hidden) return;
    const choices = profiles();
    if (!choices.some(p => p.id === selectedId)) selectedId = choices[0]?.id ?? null;
    const html = choices.length > 1 ? `<label class="quest-profile-label" for="quest-profile">${esc(t('quests.profile'))}</label><select id="quest-profile">${choices.map(p => `<option value="${esc(p.id)}"${p.id === selectedId ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select>` : '';
    if (participants.innerHTML !== html) {
      const focused = participants.contains(document.activeElement);
      participants.innerHTML = html;
      if (focused) participants.querySelector<HTMLElement>('select')?.focus();
    }
    $('m-title').textContent = t('quests.title');
    const closeLabel = t('screens.common.close');
    if ($('quest-close').textContent !== closeLabel) $('quest-close').textContent = closeLabel;
    list.render();
  }
  $('quest-close').addEventListener('click', close);
  participants.addEventListener('change', event => {
    selectedId = (event.target as HTMLSelectElement).value;
    list.render();
  });
  el.addEventListener('keydown', event => {
    // Keep local tabs and Escape out of the game's spatial keyboard navigation.
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); close(); return; }
    if (event.key !== 'Tab') return;
    const controls = [...el.querySelectorAll<HTMLElement>('button:not([disabled]):not([tabindex="-1"]),select:not([disabled])')].filter(control => control.getClientRects().length > 0);
    const first = controls[0], last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  });
  const announced = new Set<string>();
  ctx.quests?.subscribe(event => {
    render();
    if (!event) return;
    const key = `${event.profileId}:${[...event.instanceIds].sort().join(',')}`;
    if (announced.has(key)) return;
    announced.add(key);
    if (ctx.query.features.quests) {
      const message = t('quests.notification', { n: event.gold });
      noticeTexts.add(message);
      toast({ ic: '✓', title: message, sub: '', show: () => ctx.query.features.quests });
    }
  });
  onLangChange(render);
  return {
    el, def: QUESTS_DEF, render, close,
    open(nextFrom, opener, period = 'daily') {
      if (!ctx.query.features.quests) return;
      if (el.hidden) previousTitle = $('m-title').textContent ?? '';
      origin = opener; from = nextFrom; selectedId = profiles()[0]?.id ?? null;
      ctx.router.show(QUESTS_DEF.id);
      list.setPeriod(period);
      render();
      const initial = el.querySelector<HTMLElement>('#quest-profile')
        ?? el.querySelector<HTMLElement>('[role=tab][aria-selected=true]')
        ?? el.querySelector<HTMLElement>('[data-quest-retry],#quest-close');
      initial?.focus();
    },
  };
}
