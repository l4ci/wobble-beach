import { FEEDBACK_RATINGS, type AdminFeedbackMessage, type AdminFeedbackMessages, type AdminFeedbackRatings, type FeedbackKind } from '@wobble/shared/protocol';
import { getLang, t, type TextKey } from '../../i18n';
import { adminTile } from '../components/admin-tile';
import { CHART_STYLES, chartNumber, mountLineChart, type LineChartSpec } from '../components/line-chart';
import { ratingFace, ratingFill } from '../components/rating-faces';
import type { AdminUi, AdminView, ReplayWatch } from '../contracts/admin';
import { $, esc } from '../dom';

const PAGES = ['ratings', 'texts', 'bugs'] as const;
type Page = typeof PAGES[number];
const KIND: Record<Exclude<Page, 'ratings'>, FeedbackKind> = { texts: 'feedback', bugs: 'bug' };
const WEEK_MS = 7 * 86_400_000;

/** The Feedback tab of the admin screen (#3096). */
export const ADMIN_FEEDBACK_HTML = `<section id="admin-feedback" class="sect" hidden>
    <div class="admin-periods" id="admin-feedback-pages" role="group" aria-labelledby="admin-tab-feedback">${PAGES.map(p => `<button class="chip" data-page="${p}" data-i18n="admin.feedback.${p}Tab"></button>`).join('')}</div>
    <p id="admin-feedback-off" class="ap-off" data-i18n="admin.feedback.off" hidden></p>
    <p id="admin-feedback-status" role="status" aria-live="polite"></p>
    <div id="admin-feedback-body"></div>
    <button id="admin-feedback-next" class="btn" data-i18n="admin.feedback.next" hidden></button>
  </section>`;

const oneDecimal = (n: number): string => n.toLocaleString(getLang(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const ofFive = (n: string): string => `${n} / ${FEEDBACK_RATINGS.length}`;

/** One point per week from the first to the last one with a rating. A week without ratings is a gap, not a zero. */
export function feedbackWeeks(weeks: AdminFeedbackRatings['weeks']): LineChartSpec {
  const byWeek = new Map(weeks.map(w => [w.week, w])), days: string[] = [];
  if (weeks.length) for (let at = Date.parse(weeks[0]!.week), end = Date.parse(weeks.at(-1)!.week); at <= end; at += WEEK_MS) days.push(new Date(at).toISOString().slice(0, 10));
  const rows = days.map(day => byWeek.get(day));
  return { id: 'admin-feedback-weeks', title: t('admin.feedback.weekly'), days, top: FEEDBACK_RATINGS.length, series: [{
    id: 'average', label: t('admin.feedback.average'), style: CHART_STYLES.blue, values: rows.map(w => w ? w.sum / w.count : null),
    valueLabels: rows.map(w => w ? `${ofFive(oneDecimal(w.sum / w.count))} · ${t('admin.feedback.count', { count: chartNumber(w.count) })}` : t('admin.chart.noData')),
  }] };
}
export function feedbackRatingsHtml(r: AdminFeedbackRatings): string {
  const total = r.counts.reduce((a, b) => a + b, 0), sum = r.counts.reduce((a, n, i) => a + n * FEEDBACK_RATINGS[i]!, 0), most = Math.max(1, ...r.counts);
  const tiles = `<dl class="admin-tiles">${adminTile(t('admin.feedback.average'), total ? ofFive(oneDecimal(sum / total)) : '–')}${adminTile(t('admin.feedback.ratingsTab'), chartNumber(total))}</dl>`;
  if (!total) return `${tiles}<p class="ap-empty">${esc(t('admin.feedback.noRatings'))}</p>`;
  const rows = [...FEEDBACK_RATINGS].reverse().map(n => `<li data-rating="${n}">${ratingFace(n)}<span>${n}</span><i class="af-bar"><i style="width:${r.counts[n - 1]! / most * 100}%;background:${ratingFill(n)}"></i></i><b>${esc(chartNumber(r.counts[n - 1]!))}</b></li>`).join('');
  return `${tiles}<h3>${esc(t('admin.feedback.each'))}</h3><ol class="af-counts">${rows}</ol>
    <h3>${esc(t('admin.feedback.weekly'))}</h3><p>${esc(t('admin.feedback.weeklyHint'))}</p><div class="chart" id="admin-feedback-weeks"></div>`;
}

function part(tag: string, className: string, text = ''): HTMLElement {
  const el = document.createElement(tag);
  el.className = className; el.textContent = text;
  return el;
}
const REPLAY_TEXT: Record<Exclude<ReplayWatch, 'playing' | 'stale'> | 'loading', TextKey> = {
  loading: 'admin.feedback.replayLoading', unplayable: 'admin.feedback.unplayable', gone: 'admin.feedback.gone', failed: 'admin.feedback.replayFailed', 'rate-limited': 'admin.rate-limited',
};
/** Text of a stranger: always `textContent`, runs of empty lines closed up, and its writing direction stays inside its own paragraph. */
export function feedbackMessage(m: AdminFeedbackMessage, watch: (m: AdminFeedbackMessage) => void): HTMLElement {
  const row = document.createElement('li');
  const sender = part('bdi', '', m.sender ? m.sender.name ?? m.sender.accountId : t(m.tech ? 'admin.feedback.noAccount' : 'admin.feedback.anonymous'));
  const meta = part('p', 'ap-meta', `${new Date(m.at).toLocaleString(getLang(), { dateStyle: 'medium', timeStyle: 'short' })} · `);
  meta.appendChild(sender);
  row.appendChild(meta);
  if (m.rating !== null) {
    const rating = part('p', 'af-rating');
    rating.innerHTML = `${ratingFace(m.rating)}<span>${ofFive(String(m.rating))}</span>`;
    row.appendChild(rating);
  }
  const text = part('p', 'ap-text af-text', m.text.trim().replace(/\s*[\n\u2028\u2029]\s*/g, '\n'));
  text.dir = 'auto';
  row.appendChild(text);
  if (!m.tech) return row;
  row.appendChild(part('p', 'af-tech', [m.tech.version, m.tech.browser, m.tech.device, m.tech.screen, m.tech.lang, m.tech.from].join(' · ')));
  if (m.replay !== 'kept') { row.appendChild(part('p', 'af-tech', t(m.replay === 'dropped' ? 'admin.feedback.dropped' : 'admin.feedback.noReplay'))); return row; }
  const button = part('button', 'btn', t('admin.feedback.watch')), status = part('p', 'af-replay');
  button.dataset.replay = m.id; button.addEventListener('click', () => { watch(m); });
  status.dataset.replayStatus = m.id; status.setAttribute('role', 'status');
  row.appendChild(button); row.appendChild(status);
  return row;
}

export interface AdminFeedbackTab {
  render(active: boolean): void;
  open(): void;
  refresh(active: boolean): void;
  reset(): void;
  /** Whether the viewer was opened from here: the way back leads to the same message, once. */
  returning(): boolean;
  /** Puts the focus, and with it the scroll position, back on the message whose replay was played. */
  returned(): void;
  asOf(): string | undefined;
}
/** Each page loads at its first look and after Refresh, at the newest message. */
export function mountAdminFeedback(admin: () => AdminUi | undefined): AdminFeedbackTab {
  let page: Page = 'ratings', active = false, drawn: unknown = null, drawnLang = '';
  let loaded = new Set<Page>();
  let replay: { id: string; version: string; state: ReplayWatch | 'loading' } | null = null;
  const chips = [...$('admin-feedback-pages').querySelectorAll<HTMLElement>('[data-page]')], body = $('admin-feedback-body'), next = $('admin-feedback-next');
  const read = (v: AdminView): { data: AdminFeedbackRatings | AdminFeedbackMessages | null; status: AdminView['status'] } =>
    page === 'ratings' ? { data: v.feedbackRatings, status: v.feedbackRatingsStatus } : page === 'texts' ? { data: v.feedback, status: v.feedbackStatus } : { data: v.bugs, status: v.bugsStatus };
  const current = () => { const v = admin()?.view; return v?.allowed ? read(v) : { data: null, status: 'denied' as const }; };
  function load(cursor?: string): void {
    loaded.add(page);
    void (page === 'ratings' ? admin()?.loadFeedbackRatings() : admin()?.loadFeedback(KIND[page], cursor));
  }
  function open(): void {
    if (!admin()?.view.allowed) return;
    // The ratings also say whether the server takes messages, which every page shows.
    if (page !== 'ratings' && !loaded.has('ratings')) { loaded.add('ratings'); void admin()?.loadFeedbackRatings(); }
    if (!loaded.has(page)) load();
  }
  async function watch(m: AdminFeedbackMessage): Promise<void> {
    if (replay?.state === 'loading') return;
    const mine = replay = { id: m.id, version: m.tech!.version, state: 'loading' as ReplayWatch | 'loading' };
    renderReplay();
    mine.state = await admin()?.watchFeedbackReplay(m.id, () => replay === mine && active && page === 'bugs' && !$('m-admin').hidden) ?? 'failed';
    renderReplay();
  }
  function renderReplay(): void {
    for (const button of body.querySelectorAll<HTMLElement>('[data-replay]')) button.setAttribute('aria-disabled', String(replay?.state === 'loading'));
    for (const line of body.querySelectorAll<HTMLElement>('[data-replay-status]')) {
      const state = line.dataset.replayStatus === replay?.id ? replay?.state : undefined;
      line.textContent = !state || state === 'playing' || state === 'stale' ? '' : t(REPLAY_TEXT[state], { version: replay!.version });
    }
  }
  function draw(data: AdminFeedbackRatings | AdminFeedbackMessages | null): void {
    // Drawn again only for other data, so the button in use keeps the focus.
    if (data === drawn && drawnLang === getLang()) return;
    drawn = data; drawnLang = getLang();
    body.innerHTML = '';
    if (!data) return;
    if ('counts' in data) {
      body.innerHTML = feedbackRatingsHtml(data);
      const chart = document.getElementById('admin-feedback-weeks');
      if (chart) mountLineChart(chart, feedbackWeeks(data.weeks));
      return;
    }
    if (!data.messages.length) { body.appendChild(part('p', 'ap-empty', t(data.kind === 'bug' ? 'admin.feedback.noBugs' : 'admin.feedback.noTexts'))); return; }
    const list = part('ol', 'ap-comments');
    for (const m of data.messages) list.appendChild(feedbackMessage(m, x => { void watch(x); }));
    body.appendChild(list);
  }
  function render(on: boolean): void {
    active = on;
    const { data, status } = current();
    if (status === 'denied') { loaded = new Set(); replay = null; }
    $('admin-feedback').hidden = !on || status === 'denied';
    draw(on ? data : null);   // a hidden page keeps no text of a player
    if (!on) return;
    renderReplay();
    for (const chip of chips) chip.setAttribute('aria-pressed', String(chip.dataset.page === page));
    $('admin-feedback-off').hidden = admin()?.view.feedbackRatings?.on !== false;
    $('admin-feedback-status').textContent = status === 'ready' ? '' : t(status === 'rate-limited' ? 'admin.rate-limited' : status === 'error' ? 'admin.feedback.error' : status === 'denied' ? 'admin.denied' : status === 'idle' ? 'admin.idle' : 'admin.feedback.loading');
    body.setAttribute('aria-busy', String(status === 'loading'));
    const focused = document.activeElement === next;
    next.hidden = !data || 'counts' in data || !data.nextCursor;
    next.setAttribute('aria-disabled', String(status === 'loading' || status === 'rate-limited'));   // `disabled` would take the keyboard focus away
    if (focused && next.hidden) $('admin-tab-feedback').focus();
  }
  for (const chip of chips) chip.addEventListener('click', () => { page = chip.dataset.page as Page; render(true); open(); });
  next.addEventListener('click', () => {
    const { data, status } = current();
    if (data && !('counts' in data) && data.nextCursor && status !== 'loading' && status !== 'rate-limited') load(data.nextCursor);
  });
  return {
    render, open,
    refresh(on) { if (!loaded.size) return; loaded = new Set(); if (replay?.state !== 'loading') replay = null; if (on) open(); },
    reset() { page = 'ratings'; loaded = new Set(); replay = null; },
    returning: () => replay?.state === 'playing',
    returned() {
      const id = replay?.id; replay = null;
      for (const button of body.querySelectorAll<HTMLElement>('[data-replay]')) if (button.dataset.replay === id) button.focus();
    },
    asOf: () => current().data?.asOf,
  };
}
