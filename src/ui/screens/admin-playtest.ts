import type { AdminPlaytest } from '@wobble/shared';
import { PLAYTEST_DEVICES, PLAYTEST_MATCHES, PLAYTEST_VOTE_MOVES, type PlaytestDevice, type PlaytestMatch } from '@wobble/shared/protocol';
import { getLang, t } from '../../i18n';
import { THUMB } from '../components/thumb-icon';
import type { AdminUi } from '../contracts/admin';
import type { TrialPorts } from '../contracts/playtest';
import { $, esc } from '../dom';
import { ADMIN_NUMBERS_HTML, mountAdminNumbers } from './admin-numbers';
import { adminPlaytestKey, type AdminPlaytestName } from '../text-keys';

type Filter = { controls: 'all' | PlaytestDevice; match: 'all' | PlaytestMatch };
const CHOICES = { controls: ['all', ...PLAYTEST_DEVICES], match: ['all', ...PLAYTEST_MATCHES] } as const;
const GROUPS = ['controls', 'match'] as const;
const VIEWS = ['numbers', 'votes'] as const;
const name = (n: AdminPlaytestName): string => t(adminPlaytestKey(n));
const count = (n: number): string => n.toLocaleString(getLang());

/** The Playtest tab of the admin screen (#2982). The chips stay in place, so a click on one keeps the focus while the answer loads. */
export const ADMIN_PLAYTEST_HTML = `<section id="admin-playtest" class="sect" hidden>
    <div class="admin-periods" id="admin-playtest-view" role="group" aria-labelledby="admin-tab-playtest">${VIEWS.map(v => `<button class="chip" data-view="${v}" data-i18n="admin.playtest.${v}Tab"></button>`).join('')}</div>
    ${ADMIN_NUMBERS_HTML}
    <div id="admin-playtest-votes">
    ${GROUPS.map(g => `<div class="admin-periods" id="admin-playtest-${g}" role="group" aria-labelledby="admin-playtest-${g}-name"><span class="ap-name" id="admin-playtest-${g}-name"></span>${CHOICES[g].map(c => `<button class="chip" data-choice="${c}"></button>`).join('')}</div>`).join('')}
    <p id="admin-playtest-status" role="status" aria-live="polite"></p>
    <div id="admin-playtest-body"></div>
    <button id="admin-playtest-next" class="btn" data-i18n="admin.playtest.next" hidden></button></div>
  </section>`;

const thumb = (vote: 'up' | 'down', text: string): string => `<span class="ap-thumb ${vote}">${THUMB}${esc(text)}</span>`;
function moveTile(move: AdminPlaytestName, { up, down }: { up: number; down: number }): string {
  const votes = up + down;
  return `<div class="admin-tile" data-move="${move}"><dt>${esc(name(move))}</dt><dd>${votes ? esc((up / votes).toLocaleString(getLang(), { style: 'percent' })) : '–'}</dd>
    <small>${thumb('up', count(up))} ${thumb('down', count(down))}</small><small>${esc(t('admin.playtest.votes', { count: count(votes) }))}</small></div>`;
}
/** A comment is text of a stranger: escaped, never a link, without its line breaks (300 of them would fill several screens), and its writing direction stays inside its own paragraph. */
function comment(c: AdminPlaytest['comments'][number]): string {
  const day = new Date(`${c.day}T00:00:00Z`).toLocaleDateString(getLang(), { dateStyle: 'medium', timeZone: 'UTC' });
  const votes = PLAYTEST_VOTE_MOVES.flatMap(m => c.votes[m] ? [thumb(c.votes[m], name(m))] : []).join(' ');
  return `<li><p class="ap-meta">${esc([day, name(c.device), name(c.mode)].join(' · '))}</p>${votes ? `<p class="ap-votes">${votes}</p>` : ''}<p class="ap-text" dir="auto">${esc(c.comment.replace(/\s+/g, ' '))}</p></li>`;
}
export function adminPlaytestFigures(p: AdminPlaytest): string {
  return `${p.votesOn ? '' : `<p class="ap-off">${esc(t('admin.playtest.off'))}</p>`}
    ${p.players ? `<dl class="admin-tiles">${PLAYTEST_VOTE_MOVES.map(m => moveTile(m, p.moves[m])).join('')}</dl><p>${esc(t('admin.playtest.players', { count: count(p.players) }))}</p>` : `<p class="ap-empty">${esc(t('admin.playtest.empty'))}</p>`}
    <h3>${esc(t('admin.playtest.matches'))}</h3>
    <dl class="admin-tiles">${PLAYTEST_MATCHES.map(m => `<div class="admin-tile" data-match="${m}"><dt>${esc(name(m))}</dt><dd>${esc(count(p.matches[m]))}</dd></div>`).join('')}</dl>
    <p>${esc(t('admin.playtest.matchesHint'))}</p>
    <h3>${esc(t('admin.playtest.comments'))}</h3>
    ${p.comments.length ? `<ol class="ap-comments">${p.comments.map(comment).join('')}</ol>` : `<p>${esc(t('admin.playtest.noComments'))}</p>`}`;
}

/** Whether the next page can be asked for: not during a load, and not while the server asks to wait. */
const canPage = (status: AdminUi['view']['playtestStatus']): boolean => status === 'ready' || status === 'idle';

/** Loads on the first look at the tab, on another choice and on Refresh; every one of them starts at the newest comment. */
export function mountAdminPlaytest(admin: () => AdminUi | undefined, trial: () => TrialPorts | undefined): { render(active: boolean): void; open(): void; refresh(): void; reset(): void; trialLeft(): void } {
  let numbers: ReturnType<typeof mountAdminNumbers> | null = null;   // built at the first look
  let shown: typeof VIEWS[number] = 'numbers';
  const filter: Filter = { controls: 'all', match: 'all' };
  let loaded = false;
  const load = (cursor?: string): void => {
    loaded = true;
    void admin()?.loadPlaytest({ ...(filter.controls === 'all' ? {} : { controls: filter.controls }), ...(filter.match === 'all' ? {} : { match: filter.match }), ...(cursor ? { cursor } : {}) });
  };
  const chips = (g: typeof GROUPS[number]): HTMLElement[] => [...$(`admin-playtest-${g}`).querySelectorAll<HTMLElement>('[data-choice]')];
  const views = [...$('admin-playtest-view').querySelectorAll<HTMLElement>('[data-view]')];
  for (const chip of views) chip.addEventListener('click', () => { shown = chip.dataset.view as typeof shown; render(true); });
  function render(active: boolean): void {
    const view = admin()?.view, allowed = !!view?.allowed, status = allowed ? view.playtestStatus : 'denied', data = allowed ? view.playtest : null;
    if (!allowed) loaded = false;
    $('admin-playtest').hidden = !active || !allowed;
    if (!active) return;
    for (const chip of views) chip.setAttribute('aria-pressed', String(chip.dataset.view === shown));
    if (shown === 'numbers') (numbers ??= mountAdminNumbers(trial)).show(true); else numbers?.show(false); $('admin-playtest-votes').hidden = shown !== 'votes';
    for (const g of GROUPS) {
      $(`admin-playtest-${g}-name`).textContent = name(g);
      for (const chip of chips(g)) {
        chip.textContent = name(chip.dataset.choice as AdminPlaytestName);
        chip.setAttribute('aria-pressed', String(chip.dataset.choice === filter[g]));
      }
    }
    $('admin-playtest-status').textContent = status === 'ready' ? '' : t(status === 'rate-limited' ? 'admin.rate-limited' : status === 'error' ? 'admin.playtest.error' : status === 'denied' ? 'admin.denied' : status === 'idle' ? 'admin.idle' : 'admin.playtest.loading');
    $('admin-playtest-body').innerHTML = data ? adminPlaytestFigures(data) : '';
    $('admin-playtest-body').setAttribute('aria-busy', String(status === 'loading'));
    const next = $('admin-playtest-next'), focused = document.activeElement === next;
    next.hidden = !data?.nextCursor;
    next.setAttribute('aria-disabled', String(!canPage(status)));   // `disabled` would take the keyboard focus away
    // The last page and a failed one have no button to go back to. The focus needs a control that works (`keyboard-nav.ts` takes it from anything else): Refresh is off while the server asks to wait, the tab never is.
    if (focused && next.hidden) $(data || $<HTMLButtonElement>('admin-refresh').disabled ? 'admin-tab-playtest' : 'admin-refresh').focus();
  }
  for (const g of GROUPS) for (const chip of chips(g)) chip.addEventListener('click', () => {
    (filter as Record<string, string>)[g] = chip.dataset.choice!;
    load(); render(true);
  });
  $('admin-playtest-next').addEventListener('click', () => { const view = admin()?.view; if (view?.playtest?.nextCursor && canPage(view.playtestStatus)) load(view.playtest.nextCursor); });
  return {
    render,
    open() { if (!loaded && admin()?.view.allowed) load(); },
    refresh() { if (loaded) load(); },
    reset() { loaded = false; filter.controls = 'all'; filter.match = 'all'; shown = 'numbers'; },
    trialLeft: () => numbers?.trialLeft(),
  };
}
