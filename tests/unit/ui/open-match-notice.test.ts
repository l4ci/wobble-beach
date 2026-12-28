import { afterEach, expect, it } from 'vitest';
import { LANGS, setLang, type Lang } from '../../../src/i18n';
import { onlineReturnTexts } from '../../../src/ui/components/online-return-texts';
import { bonusRunReason, openMatchLimit, openMatchReason } from '../../../src/ui/components/open-match-notice';
import type { OnlineReturnState } from '../../../src/ui/contracts/open-match';

const MIN = 60_000, HOUR = 60 * MIN;
afterEach(() => { setLang('en'); });

const LIMITS: Record<Lang, [long: string, one: string, short: string]> = {
  en: ['Finish within 5 hours and 20 minutes', 'Finish within 1 hour and 1 minute', 'Finish within 2 minutes'],
  de: ['Beende es innerhalb von 5 Stunden und 20 Minuten', 'Beende es innerhalb von 1 Stunde und 1 Minute', 'Beende es innerhalb von 2 Minuten'],
  fr: ["Termine-le d'ici 5 heures et 20 minutes", "Termine-le d'ici 1 heure et 1 minute", "Termine-le d'ici 2 minutes"],
  es: ['Termínalo en menos de 5 horas y 20 minutos', 'Termínalo en menos de 1 hora y 1 minuto', 'Termínalo en menos de 2 minutos'],
  it: ['Finiscila entro 5 ore e 20 minuti', 'Finiscila entro 1 ora e 1 minuto', 'Finiscila entro 2 minuti'],
  pl: ['Dokończ w ciągu 5 godzin i 20 minut', 'Dokończ w ciągu 1 godziny i 1 minuty', 'Dokończ w ciągu 2 minut'],
  da: ['Gør den færdig inden for 5 timer og 20 minutter', 'Gør den færdig inden for 1 time og 1 minut', 'Gør den færdig inden for 2 minutter'],
  tr: ['5 saat ve 20 dakika içinde bitir', '1 saat ve 1 dakika içinde bitir', '2 dakika içinde bitir'],
};

it.each(Object.entries(LIMITS) as [Lang, string[]][])('the open card says until when to finish the match in %s (#2733)', (lang, expected) => {
  setLang(lang);
  expect([5 * HOUR + 20 * MIN, HOUR + MIN, 2 * MIN].map(left => openMatchLimit(left, 0))).toEqual(expected);
});

it('counts a full day in hours and never shows less than a minute', () => {
  expect(openMatchLimit(24 * HOUR, 0)).toBe('Finish within 24 hours and 0 minutes');
  expect(openMatchLimit(1, 0)).toBe('Finish within 1 minute');
});

const ONLINE = { opponent: 'Mia', sets: [1, 0], score: [7, 5] } as const;
const STATES: OnlineReturnState[] = [
  { ...ONLINE, state: 'away', seconds: 42, counts: true }, { ...ONLINE, state: 'away', seconds: 1, counts: false }, { ...ONLINE, state: 'joining' },
  { ...ONLINE, state: 'over', end: 'unknown' }, { ...ONLINE, state: 'over', end: 'lost' }, { ...ONLINE, state: 'over', end: 'won' }, { ...ONLINE, state: 'over', end: 'void' },
];

it.each(LANGS)('every state of an online match of a closed page has its own words in %s (#2964)', lang => {
  setLang(lang);
  const texts = STATES.map(onlineReturnTexts);
  for (const text of texts.flatMap(x => Object.values(x) as string[])) expect(text).not.toMatch(/^(screens|online|menu)\.|[{}]/);
  expect(new Set(texts.map(x => x.line)).size).toBe(STATES.length);
  expect(texts[0].line).toContain('42');
  for (const over of texts.slice(3)) expect(over.line).not.toContain('Mia');   // it says what the end means for this player only
});

it('says what giving up costs only while the match can be given up (#2964)', () => {
  const [loss, free, joining, over] = STATES.map(onlineReturnTexts);
  expect(loss.sure).not.toBe(free.sure);
  expect([joining.sure, over.sure]).toEqual([undefined, undefined]);
});

it('closes other starts while the online match waits, not after it ended (#2964)', () => {
  const ports = (v: OnlineReturnState | null) => ({ view: () => null, online: () => ({ view: () => v && { ...v, texts: onlineReturnTexts(v) }, go() {}, dismiss() {} }) });
  expect(openMatchReason(ports(STATES[0]))).not.toBeNull();
  expect(openMatchReason(ports(STATES[2]))).not.toBeNull();
  expect(openMatchReason(ports(STATES[3]))).toBeNull();
  expect(openMatchReason(ports(null))).toBeNull();
  expect(openMatchReason({ view: () => null, online: () => null })).toBeNull();
});

it('an open match closes the Bonus Run unless it is a match of that run (#2976)', () => {
  const open = (run?: number) => ({ view: () => ({ state: 'open' as const, opponent: 'Mia', sets: [0, 0] as const, score: [1, 0] as const, expiresAt: 1, ...(run && { run }) }) });
  expect(bonusRunReason(open())).toBe(openMatchReason(open()));
  expect(bonusRunReason(open(3))).toBeNull();
  expect(bonusRunReason({ view: () => null })).toBeNull();
  expect(bonusRunReason({ ...open(3), online: () => ({ view: () => ({ ...ONLINE, state: 'joining' as const, texts: {} as never }), go() {}, dismiss() {} }) })).not.toBeNull();
});
