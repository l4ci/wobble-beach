import type { Profile } from '../../config/types';
import type { QuestInstance, QuestState } from '../../config/quests';
import type { SessionQuery, SessionView } from '../context';
import type { QuestUi } from '../contracts/quests';
import { questDefinition } from '../../profile/quest-catalogue';
import { botDifficultyName } from '../../profile/bot-label';
import { colorLabel, type ColorName } from '../../data/colors';
import { onLangChange, t, textKey } from '../../i18n';
import { esc } from '../dom';
import { itemLabel } from '../item-label';
import { toast } from './toast';

export interface QuestPorts {
  session: Pick<SessionView, 'profile' | 'profiles'>;
  query: Pick<SessionQuery, 'features' | 'profileAt'>;
  quests?: QuestUi;
}
interface PanelOptions { profileId(): string | null; period?: 'daily' | 'weekly' }
interface Surface { open(from: 'menu' | 'pause', opener: HTMLElement, period?: 'daily' | 'weekly'): void; render(): void; close(): void }
const surfaces = new WeakMap<object, Surface>();
type Period = 'daily' | 'weekly';
let panelSequence = 0;

function goal(q: QuestInstance): string {
  const p = q.params;
  const name = p.color ? colorLabel(p.color as ColorName) : p.item ? itemLabel(p.item) : p.ball ? itemLabel(p.ball) : p.botLevel !== undefined ? botDifficultyName(p.botLevel) : '';
  return t(textKey(`quests.goal.${q.typeId}`), { name });
}
function restriction(q: QuestInstance): string {
  if (q.typeId === 'D04' || q.typeId === 'W03' || q.typeId === 'W04') return t('quests.bot');
  if (q.typeId === 'D08') return t('quests.turbo');
  if (q.typeId === 'D12') return t('quests.bo3');
  const kind = questDefinition(q.typeId)?.restriction ?? 'standard';
  const modifier = q.params.rule === 'gravity' ? q.params.value === 1.4 ? 'jupiter' : 'moon' : q.params.rule === 'ball' ? q.params.value === .7 ? 'small' : 'huge' : q.params.rule === 'speed' ? 'speed' : 'touches';
  return kind === 'custom' ? t('quests.custom', { modifier: t(`quests.modifier.${modifier}`) }) : t(`quests.${kind}`);
}
function tabs(period: Period, scope: string): string {
  return `<div class="quest-tabs" role="tablist" aria-label="${esc(t('quests.title'))}"><button type="button" role="tab" data-quest-tab="daily" id="${scope}-tab-daily" aria-controls="${scope}-list" tabindex="${period === 'daily' ? 0 : -1}" aria-selected="${period === 'daily'}">${esc(t('quests.daily'))}</button><button type="button" role="tab" data-quest-tab="weekly" id="${scope}-tab-weekly" aria-controls="${scope}-list" tabindex="${period === 'weekly' ? 0 : -1}" aria-selected="${period === 'weekly'}">${esc(t('quests.weekly'))}</button></div>`;
}
function row(q: QuestInstance, pending: readonly string[]): string {
  const phase = q.receipt ? pending.includes(q.receipt) ? 'complete-pending' : 'credited' : q.progress > 0 ? 'in-progress' : 'open';
  const label = goal(q);
  return `<li data-quest-row="${esc(q.id)}" data-quest-status="${phase}" class="quest-row"><div class="quest-goal"><strong>${esc(label)}</strong><b class="quest-gold">${esc(t('quests.gold', { n: q.gold }))}</b></div><p class="quest-restriction">${esc(restriction(q))}</p><div class="quest-progress-label"><span>${q.progress} / ${q.target}</span>${phase === 'credited' ? `<span class="quest-credit">✓ ${esc(t('quests.credited', { n: q.gold }))}</span>` : phase === 'complete-pending' ? `<span class="quest-pending">${esc(t('quests.pending'))}</span>` : ''}</div><div class="quest-progress" role="progressbar" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="${q.target}" aria-valuenow="${q.progress}"><span style="width:${100 * q.progress / q.target}%"></span></div>${q.goalUpdated ? `<p class="quest-updated">${esc(t('quests.updated'))}</p>` : ''}</li>`;
}
function contents(ctx: QuestPorts, id: string | null, period: Period, pause: boolean, scope: string): string {
  if (!id) return `<p data-quest-state="no-profile">${esc(t('quests.noProfile'))}</p>`;
  const view = ctx.quests?.view(id);
  if (!view || view.status === 'loading') return `<p role="status" data-quest-state="loading">${esc(t('quests.loading'))}</p>`;
  if (view.status === 'unsupported') return `<p data-quest-state="unsupported">${esc(t('quests.unsupported'))}</p>`;
  const state = view.state;
  const error = view.status === 'error' ? `<div class="quest-error" role="status"><p>${esc(t('quests.error'))}</p><button type="button" data-quest-retry="save">${esc(t('quests.retry'))}</button></div>` : '';
  if (!state) {
    const status = view.status === 'saving' ? 'saving' : 'loading';
    return error || `<p role="status" data-quest-state="${status}">${esc(t(`quests.${status}`))}</p>`;
  }
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return `${error}${tabs(period, scope)}<div id="${scope}-list" role="tabpanel" aria-labelledby="${scope}-tab-${period}"><ul class="quest-list" data-quest-period="${period}">${state[period].quests.map(q => row(q, view.pendingReceiptIds)).join('')}</ul></div><footer class="quest-footer"><p>${esc(t(period === 'daily' ? 'quests.dailyReset' : 'quests.weeklyReset'))}</p>${state.zone !== zone ? `<p class="quest-zone">${esc(t('quests.zone', { zone: state.zone }))}</p>` : ''}${pause ? `<p class="quest-durable">${esc(t('quests.durable'))}</p>` : ''}${state.archived.length ? `<p class="quest-previous">${esc(t('quests.previous'))}</p>` : ''}</footer>`;
}
/** Replacing an identical node can swallow WebKit's pending click. Keep live focus across changed data. */
function paint(root: HTMLElement, html: string): void {
  if (root.innerHTML === html) return;
  const active = document.activeElement as HTMLElement | null;
  const selector = active && root.contains(active) ? active.id ? `#${active.id}` : active.dataset.questRetry ? '[data-quest-retry]' : active.dataset.questTab ? `[data-quest-tab="${active.dataset.questTab}"]` : null : null;
  root.innerHTML = html;
  if (selector) (root.querySelector<HTMLElement>(selector) ?? root.querySelector<HTMLElement>('#quest-close'))?.focus();
}
function bind(root: HTMLElement, ctx: QuestPorts, selected: () => string | null, tab: (period: Period) => void): void {
  root.addEventListener('click', event => {
    const control = (event.target as Element | null)?.closest<HTMLElement>('[data-quest-tab],[data-quest-retry]');
    if (!control || !root.contains(control)) return;
    const period = control.dataset.questTab;
    if (period === 'daily' || period === 'weekly') tab(period);
    else {
      const id = selected();
      if (id) void ctx.quests?.retry(id).catch(() => {
        // The service publishes persistence failures as status 'error'; retry owns no second UI message.
      });
    }
  });
  root.addEventListener('keydown', event => {
    const current = (event.target as HTMLElement).dataset.questTab;
    if (!current || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 'daily' : event.key === 'End' ? 'weekly' : current === 'daily' ? 'weekly' : 'daily';
    tab(next);
    root.querySelector<HTMLElement>(`[data-quest-tab="${next}"]`)?.focus();
  });
}
/** Canonical inline card; catalog and main menu consume exactly this factory. Reads never activate quests. */
export function mountQuestPanel(root: HTMLElement, ctx: QuestPorts, options: PanelOptions): { render(): void } {
  let period = options.period ?? 'daily';
  root.classList.add('quest-panel');
  const scope = root.id || `quest-panel-${++panelSequence}`; root.id = scope;
  function render(): void {
    root.hidden = !ctx.query.features.quests;
    if (root.hidden) return;
    const profile = ctx.session.profiles.find(p => p.id === options.profileId());
    paint(root, `<h2>${esc(t('quests.title'))}${profile ? ` <span>· ${esc(profile.name)}</span>` : ''}</h2>${contents(ctx, options.profileId(), period, false, scope)}`);
  }
  bind(root, ctx, options.profileId, value => { period = value; render(); });
  ctx.quests?.subscribe(() => render()); onLangChange(render); render();
  return { render };
}
/** One native modal per shared screen context, reached from both home and pause. */
export function questSurface(ctx: QuestPorts): Surface {
  const existing = surfaces.get(ctx); if (existing) return existing;
  const dialog = document.createElement('dialog'); dialog.id = 'quest-dialog'; dialog.className = 'quest-sheet';
  dialog.setAttribute('aria-labelledby', 'quest-title'); document.body.append(dialog);
  const noticeTexts = new Set<string>();
  let origin: HTMLElement | null = null, from: 'menu' | 'pause' = 'menu', selectedId: string | null = null, period: Period = 'daily';
  const profiles = (): Profile[] => {
    const choices = from === 'menu' ? [ctx.session.profile] : [ctx.query.profileAt(0), ctx.query.profileAt(1)];
    return choices.filter((p): p is Profile => !!p).filter((p, i, all) => all.findIndex(other => other.id === p.id) === i);
  };
  function close(): void { if (!dialog.open) return; dialog.close(); if (origin?.isConnected) origin.focus(); }
  function render(): void {
    if (!ctx.query.features.quests) {
      close();
      const notice = document.getElementById('toast');
      if (notice && [...noticeTexts].some(message => notice.textContent?.includes(message))) notice.classList.remove('show');
      return;
    }
    if (!dialog.open) return;
    const choices = profiles(); if (!choices.some(p => p.id === selectedId)) selectedId = choices[0]?.id ?? null;
    paint(dialog, `<header class="quest-sheet-head"><button type="button" id="quest-close">← ${esc(t('quests.close'))}</button><h2 id="quest-title">${esc(t('quests.title'))}${choices.length === 1 ? ` · ${esc(choices[0].name)}` : ''}</h2></header>${choices.length > 1 ? `<label class="quest-profile-label" for="quest-profile">${esc(t('quests.profile'))}</label><select id="quest-profile">${choices.map(p => `<option value="${esc(p.id)}"${p.id === selectedId ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select>` : ''}${contents(ctx, selectedId, period, from === 'pause', 'quest-dialog')}`);
  }
  bind(dialog, ctx, () => selectedId, value => { period = value; render(); });
  dialog.addEventListener('click', event => { if ((event.target as Element | null)?.closest('#quest-close')) close(); });
  dialog.addEventListener('change', event => { if ((event.target as HTMLElement).id === 'quest-profile') { selectedId = (event.target as HTMLSelectElement).value; render(); } });
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  dialog.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.key !== 'Tab') return;
    // Native dialogs may hand focus to the embedding page at an iframe boundary. Keep the sheet's cycle local.
    const controls = [...dialog.querySelectorAll<HTMLElement>('button:not([disabled]):not([tabindex="-1"]),select:not([disabled])')].filter(el => el.getClientRects().length > 0);
    const first = controls[0], last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  });
  const announced = new Set<string>();
  ctx.quests?.subscribe(event => {
    render();
    if (event) {
      const key = `${event.profileId}:${[...event.instanceIds].sort().join(',')}`;
      if (!announced.has(key)) {
        announced.add(key);
        if (ctx.query.features.quests) {
          const message = t('quests.notification', { n: event.gold }); noticeTexts.add(message);
          toast({ ic: '✓', title: message, sub: '', show: () => ctx.query.features.quests });
        }
      }
    }
  });
  onLangChange(render);
  const surface: Surface = { render, close, open(nextFrom, opener, nextPeriod = 'daily') {
    if (!ctx.query.features.quests) return;
    origin = opener; from = nextFrom; period = nextPeriod; selectedId = profiles()[0]?.id ?? null;
    if (!dialog.open) dialog.showModal(); render(); dialog.querySelector<HTMLElement>('#quest-close')?.focus();
  } };
  surfaces.set(ctx, surface); return surface;
}

/** Accessible compact entry summary; receipts still pending a save are excluded from its completed count. */
export function questSummary(state: QuestState | null, pending: readonly string[]): string {
  const count = (kind: Period): number => state?.[kind].quests.filter(q => q.receipt && !pending.includes(q.receipt)).length ?? 0;
  return t('quests.summary', { daily: count('daily'), weekly: count('weekly') });
}

/** Current daily and weekly goals still below target; null means the board is not available. */
export function questOpenCount(state: QuestState | null): number | null {
  if (!state) return null;
  return [...state.daily.quests, ...state.weekly.quests].filter(quest => quest.progress < quest.target).length;
}
