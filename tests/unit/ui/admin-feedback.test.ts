import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setLang, t } from '../../../src/i18n';
import type { ReplayWatch } from '../../../src/ui/contracts/admin';
import { adminTile } from '../../../src/ui/components/admin-tile';
import { lineChartHtml } from '../../../src/ui/components/line-chart';
import { feedbackMessage, feedbackRatingsHtml, feedbackWeeks, mountAdminFeedback } from '../../../src/ui/screens/admin-feedback';
import { demoAdminBugs, demoAdminFeedback, demoAdminRatings } from '../../../tools/ui-library/net-fixture';
import { ratingChart } from '../../../src/ui/screens/admin';
import { ElementFake, stubDocument } from './fake-dom';

const words = (html: string): string => html.replace(/<svg.*?<\/svg>/gs, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const textOf = (el: ElementFake): string => [el.textContent, ...el.descendants().map(c => c.textContent)].join('|');
class Box extends ElementFake {
  override querySelectorAll(selector: string): ElementFake[] {
    const name = selector.slice(6, -1).replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
    return this.descendants().filter(c => c.dataset[name] !== undefined);
  }
}
let nodes: Map<string, Box>, focused: ElementFake | null;
const get = (id: string): Box => { let n = nodes.get(id); if (!n) nodes.set(id, n = new Box()); return n; };
beforeEach(() => {
  setLang('en'); nodes = new Map(); focused = null;
  const make = () => { const el = new ElementFake(); return Object.assign(el, { focus() { focused = el; } }); };
  stubDocument({ getElementById: (id: string) => id === 'admin-feedback-weeks' ? null : get(id), createElement: make, activeElement: null });
  for (const page of ['ratings', 'texts', 'bugs']) { const chip = new ElementFake(); chip.dataset.page = page; get('admin-feedback-pages').appendChild(chip); }
});
afterEach(() => { vi.unstubAllGlobals(); setLang('de'); });

function setup(answer: () => Promise<ReplayWatch> = async () => 'playing') {
  const view = { allowed: true, ratings: demoAdminRatings(), ratingsStatus: 'ready', texts: demoAdminFeedback(), textsStatus: 'ready', bugs: demoAdminBugs(), bugsStatus: 'ready' };
  const admin = { view, loadRatings: vi.fn(async () => {}), loadMessages: vi.fn(async () => {}), watchReplay: vi.fn((_id: string, _wanted: () => boolean) => answer()) };
  const tab = mountAdminFeedback(admin as never, { tile: adminTile, chart() {} });
  tab.render(true); tab.open();
  return { view, admin, tab, body: get('admin-feedback-body'), page: (n: number) => { get('admin-feedback-pages').children[n]!.click(); } };
}

it('3096 shows the average, the number of ratings and the number of each', () => {
  const text = words(feedbackRatingsHtml(demoAdminRatings(), adminTile));
  expect(text).toContain('Average 4.2 / 5'); expect(text).toContain('Ratings 158');
  expect(text).toContain('5 71 4 58 3 19 2 6 1 4');
});
it('3096 without ratings there is no average and no chart', () => {
  const html = feedbackRatingsHtml({ ...demoAdminRatings(), counts: [0, 0, 0, 0, 0], weeks: [] }, adminTile);
  expect(words(html)).toContain('Average –'); expect(html).toContain(t('admin.feedback.noRatings')); expect(html).not.toContain('admin-feedback-weeks');
});
it('3096 a week without ratings is a gap in the chart, not a zero; the scale is always 0 to 5', () => {
  const spec = feedbackWeeks(demoAdminRatings().weeks);
  expect(spec.days).toEqual(['2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21']);
  expect(spec.values.map(v => v === null ? null : Math.round(v * 10) / 10)).toEqual([3.5, 3.7, 3.9, null, 4.3, 4.9]);
  expect(spec.valueLabels![0]).toBe('3.5 / 5 · Ratings: 20');
  const low = lineChartHtml(ratingChart(feedbackWeeks([{ week: '2026-12-21', count: 1, sum: 1 }])), 500);
  expect([...low.matchAll(/text-anchor="end">(\d)</g)].map(m => m[1])).toEqual(['0', '1', '2', '3', '4', '5']);
});
it('3096 a text with HTML goes in as text, and empty lines are closed up', () => {
  const [, spaced, html] = demoAdminFeedback().messages;
  const row = feedbackMessage(html!, () => {}) as unknown as ElementFake;
  expect(textOf(row)).toContain('<b>Not bold</b> <img src=x onerror=alert(1)> https://example.com');
  expect([row, ...row.descendants()].map(n => n.html).join('')).toBe('');
  expect(textOf(feedbackMessage(spaced!, () => {}) as unknown as ElementFake)).toContain('Good game.\nThe quick match');
});
it('3096 names the sender by the name, else the account id, else as nobody known', () => {
  const senders = [...demoAdminFeedback().messages, ...demoAdminBugs().messages].map(m => (feedbackMessage(m, () => {}) as unknown as ElementFake).children[0]!.children[0]!.textContent);
  expect(senders).toEqual(['Anonymous', 'Sunny', '00000000-0000-4000-8000-000000000902', 'Sunny', 'No account', 'Sunny']);
});
it('3096 each page loads once, the next page by its cursor, and Refresh starts at the newest', () => {
  const s = setup(); expect(s.admin.loadRatings).toHaveBeenCalledOnce();
  s.page(1); s.page(2); s.page(1);
  expect(s.admin.loadMessages.mock.calls).toEqual([['feedback', undefined], ['bug', undefined]]);
  get('admin-feedback-next').click();
  expect(s.admin.loadMessages).toHaveBeenLastCalledWith('feedback', s.view.texts.nextCursor);
  s.view.textsStatus = 'loading'; s.tab.render(true); get('admin-feedback-next').click();
  expect(s.admin.loadMessages).toHaveBeenCalledTimes(3);
  s.view.textsStatus = 'ready'; s.tab.refresh(true);
  expect(s.admin.loadMessages).toHaveBeenLastCalledWith('feedback', undefined); expect(s.admin.loadRatings).toHaveBeenCalledTimes(2);
});
it('3096 a denied admin and a hidden tab leave no text of a player on the page', () => {
  const s = setup(); s.page(1);
  expect(textOf(s.body)).toContain('More beaches');
  s.tab.render(false); expect(textOf(s.body)).not.toContain('More beaches');
  s.tab.render(true); expect(textOf(s.body)).toContain('More beaches');
  s.view.allowed = false; s.tab.render(true);
  expect(textOf(s.body)).not.toContain('More beaches'); expect(get('admin-feedback').hidden).toBe(true); expect(s.tab.asOf()).toBeUndefined();
});
it.each([['unplayable', 'version 0.39.0'], ['gone', 'no longer there'], ['failed', 'could not be loaded'], ['rate-limited', 'Too many requests']] as const)('3096 a replay that is %s says so at its report', async (result, text) => {
  const s = setup(async () => result); s.page(2);
  s.body.querySelectorAll('[data-replay]')[0]!.click();
  expect(s.body.querySelectorAll('[data-replay-status]')[0]!.textContent).toBe(t('admin.feedback.replayLoading'));
  s.body.querySelectorAll('[data-replay]')[0]!.click(); expect(s.admin.watchReplay).toHaveBeenCalledOnce();
  await vi.waitFor(() => { expect(s.body.querySelectorAll('[data-replay-status]')[0]!.textContent).toContain(text); });
  expect(s.tab.returning()).toBe(false);
});
it('3096 after the viewer the focus is back on the report, once; a replay is not wanted on another page', async () => {
  const s = setup(); s.page(2);
  const button = s.body.querySelectorAll('[data-replay]')[0]!; button.click();
  const wanted = s.admin.watchReplay.mock.calls[0]![1];
  expect(wanted()).toBe(true); s.page(1); expect(wanted()).toBe(false); s.page(2);
  await vi.waitFor(() => { expect(s.tab.returning()).toBe(true); });
  s.tab.returned();
  expect(focused!.dataset.replay).toBe(button.dataset.replay); expect(s.tab.returning()).toBe(false);
});
