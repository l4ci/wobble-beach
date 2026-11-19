import { describe, expect, it } from 'vitest';
import { NEWS, newsText, neighbours, newestFirst, newsIdFromPath, unreadCount, type NewsEntry } from '../../../src/data/news';

const text = { headline: 'h', extract: 'e', body: 'b' };
const entry = (id: string, date: string): NewsEntry => ({ id, date, de: text, en: text });
const DAY = 86_400_000;
const at = (date: string, hour = 12) => Date.parse(`${date}T${String(hour).padStart(2, '0')}:00:00Z`);

describe('newestFirst', () => {
  it('orders by date descending and keeps later-listed entries first on a tie', () => {
    const list = [entry('a', '2026-01-01'), entry('c', '2026-03-01'), entry('b', '2026-03-01'), entry('d', '2026-02-01')];
    expect(newestFirst(list).map(e => e.id)).toEqual(['b', 'c', 'd', 'a']);
  });
  it('does not mutate its input', () => {
    const list = [entry('a', '2026-01-01'), entry('b', '2026-02-01')];
    newestFirst(list);
    expect(list.map(e => e.id)).toEqual(['a', 'b']);
  });
});

describe('unreadCount', () => {
  const list = [entry('old', '2026-01-01'), entry('mid', '2026-02-05'), entry('new', '2026-02-09')];
  it('uses the previous visit day inclusively instead of the guest window', () => {
    const posts = [entry('before', '2026-02-01'), entry('same-day', '2026-02-02'), entry('after', '2026-02-09')];
    expect(unreadCount(posts, [], at('2026-02-10'), '2026-02-02T23:59:59Z')).toBe(2);
    expect(unreadCount(posts, ['same-day'], at('2026-02-10'), '2026-02-02T23:59:59Z')).toBe(1);
    expect(unreadCount(posts, [], at('2026-02-10'), '2026-02-10T00:01:00Z')).toBe(0);
  });
  it('counts only entries of the last 7 days that are not read', () => {
    expect(unreadCount(list, [], at('2026-02-10'))).toBe(2);
    expect(unreadCount(list, ['new'], at('2026-02-10'))).toBe(1);
    expect(unreadCount(list, ['new', 'mid'], at('2026-02-10'))).toBe(0);
  });
  it('the window is 7 whole days: day 6 counts, day 7 does not', () => {
    const one = [entry('x', '2026-02-01')];
    expect(unreadCount(one, [], at('2026-02-07', 23))).toBe(1);
    expect(unreadCount(one, [], at('2026-02-08', 0))).toBe(0);
    expect(unreadCount(one, [], Date.parse('2026-02-01T00:00:00Z') + 7 * DAY)).toBe(0);
  });
  it('ignores read ids that do not exist', () => {
    expect(unreadCount(list, ['ghost'], at('2026-02-10'))).toBe(2);
  });
});

describe('neighbours', () => {
  const list = [entry('a', '2026-01-01'), entry('b', '2026-02-01'), entry('c', '2026-03-01')];
  it('prev is the older, next the newer entry; both are null at the ends', () => {
    expect(neighbours(list, 'b')).toEqual({ prev: list[0], next: list[2] });
    expect(neighbours(list, 'a').prev).toBeNull();
    expect(neighbours(list, 'c').next).toBeNull();
  });
  it('unknown ids have no neighbours', () => {
    expect(neighbours(list, 'zzz')).toEqual({ prev: null, next: null });
  });
});

describe('newsIdFromPath', () => {
  it('reads the id of #/news/<id>', () => {
    expect(newsIdFromPath('/news/hello-world')).toBe('hello-world');
    expect(newsIdFromPath('/news/v0-10-0')).toBe('v0-10-0');
  });
  it('rejects everything else', () => {
    for (const p of ['/news', '/news/', '/news/a/b', '/news/<script>', '/credits', '', '/news/%E0%A4%A', '/news/A B']) expect(newsIdFromPath(p)).toBeNull();
  });
});

describe('NEWS content', () => {
  it('announces the gold move as the newest post with the approved DE/EN body (#1202)', () => {
    const post = newestFirst(NEWS)[0];
    expect(post.id).toBe('gold-moves-to-server');
    expect(NEWS.at(-1)).toBe(post);
    expect(post.date).toBe('2026-11-19');
    expect(post.de.body).toBe('Gold und Belohnungen ziehen bald auf den Server um. Damit bleibt dein Fortschritt sicher und fair. Bis dahin ändert sich nichts. Melde dich an und synchronisiere dein Profil, damit nichts verloren geht.\n\nWer als Gast spielt: Gold und Gegenstände aus dem Gastspiel werden nach der Umstellung nicht mehr in ein neues Konto übernommen, melde dich also vorher an. Den genauen Termin geben wir rechtzeitig bekannt.');
    expect(post.en.body).toBe('Gold and rewards will soon move to the server. That keeps your progress safe and fair. Nothing changes until then. Sign in and sync your profile so that nothing gets lost.\n\nIf you play as a guest: gold and items from guest play will not be carried over to a new account after the change, so sign in before it. We will announce the exact date in good time.');
  });
  it('has unique ids, valid dates and complete de/en texts', () => {
    expect(new Set(NEWS.map(e => e.id)).size).toBe(NEWS.length);
    expect(NEWS.length).toBeGreaterThan(0);
    for (const e of NEWS) {
      expect(e.id).toMatch(/^[a-z0-9-]+$/);
      expect(e.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      for (const l of [e.de, e.en]) for (const k of ['headline', 'extract', 'body'] as const) expect(l[k].trim().length).toBeGreaterThan(0);
    }
  });
  it('the Hello world post is the oldest entry and unread on a fresh device while recent', () => {
    const hello = NEWS.find(e => e.id === 'hello-world')!;
    expect(newestFirst(NEWS).at(-1)).toBe(hello);
    expect(unreadCount(NEWS, [], Date.parse(`${hello.date}T12:00:00Z`))).toBeGreaterThanOrEqual(1);
  });
});

// A fixture catalogue exercises a future locale without shipping translations.
it('news uses the selected fixture text, then English, then German', () => {
  const de = { ...text, headline: 'German' }, en = { ...text, headline: 'English' };
  const fixture = { ...text, headline: 'Selected' };
  const post = { id: 'fixture', date: '2026-01-01', de, en, fixture };
  expect(newsText(post, 'fixture')).toBe(fixture);
  expect(newsText({ de, en }, 'fixture')).toBe(en);
  expect(newsText({ de }, 'fixture')).toBe(de);
  for (const code of ['es', 'it', 'pl', 'fr', 'tr', 'da']) expect(newsText(post, code)).toBe(en);
});
