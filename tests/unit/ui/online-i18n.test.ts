import { afterEach, describe, expect, it } from 'vitest';
import { LANGS, loadLang, setLang, t } from '../../../src/i18n';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { UNRATED } from '../../../src/config/match-policy';
import type { OnlineFailure, OnlineView } from '../../../src/config/online-view';
import { endModel } from '../../../src/ui/screens/online-end';
import { pauseNote } from '../../../src/ui/screens/online-pause';
import { linkLabel, onlineErrorText, ruleLabels, statusModel } from '../../../src/ui/screens/online-status';

afterEach(() => setLang('de'));

const rules = { mode: 'online', turbo: true, setsMode: 3, custom: { ...CUSTOM_DEFAULT } } as const;
const customRules = { ...rules, custom: { ...CUSTOM_DEFAULT, on: true } };
const view = (over: Partial<OnlineView['conn']> = {}, rest: Partial<OnlineView> = {}): OnlineView => ({
  reach: 'ok', side: 0, rules, cosmetics: [{ name: 'Ann', color: 'Orange', country: 'XX', level: null }, { name: 'Ben', color: 'Blau', country: 'XX', level: null }], phase: 'idle', pauseRemote: null, reconnectLeft: 0, pauseLeft: 60, pauseHeld: false, pauseBudgetLeft: [30, 30], canEndPause: false, connectionAlive: true, message: '', afk: [{ warning: false, left: 0 }, { warning: false, left: 0 }],
  conn: { phase: 'idle', role: null, code: '', error: null, pairType: null, rematch: { mine: false }, quick: false, alternatives: false, background: false, acceptLeft: null, policy: UNRATED, searchSince: 0, ...over },
  ...rest,
});
const GERMAN = /[äöüß]|\b(Raum|Gegner|Verbindung|Warte|Satz|Eigener|Spielstände)\b/;

describe('Server nicht erreichbar (#1426 T3)', () => {
  it.each(LANGS)('%s: the search failure and the card texts are translated', async lang => {
    await loadLang(lang); setLang(lang);
    const texts = [onlineErrorText('unreachable'), t('online.status.retry'), t('menu.online.unreachable'), t('menu.online.offline'), t('menu.online.retry')];
    for (const text of texts) expect(text).not.toMatch(/^(online|menu)\./);
    if (lang !== 'en') { setLang('en'); const en = [onlineErrorText('unreachable'), t('menu.online.offline')]; setLang(lang); expect([texts[0], texts[3]]).not.toEqual(en); }
    if (lang === 'de') expect(texts[0]).toBe('Server nicht erreichbar');
  });
});

describe('Online-Texte folgen der Sprache', () => {
  it('de: Fehlertexte und Regeln wie vorher', () => {
    expect(onlineErrorText('not-found')).toBe('Raum nicht gefunden');
    expect(ruleLabels(rules)).toEqual(['Turbo', 'Best of 3']);
    expect(ruleLabels({ ...rules, setsMode: 1 })).toEqual(['Turbo', '1 Satz']);
  });
  it('de: alle Eigenen Regeln in Menü-Reihenfolge', () => {
    expect(ruleLabels(customRules)).toEqual(['Eigener Modus', 'Tempo ×1', '1 Satz', 'bis 15', 'mit Vorsprung', 'Schwerkraft ×1', 'Ball ×1', 'Berührungen 3']);
    const all = ruleLabels({ ...rules, custom: { ...CUSTOM_DEFAULT, on: true, deuce: false, touches: 99, net: 0.7, bounce: 1.2, blob: 1.35 } });
    expect(all.slice(7)).toEqual([t('online.rule.touches', { n: '∞' }), t('online.rule.net', { n: 0.7 }), t('online.rule.bounce', { n: 1.2 }), t('online.rule.wobble', { n: 1.35 })]);
    expect(all[4]).toBe(t('online.rule.leadOff'));
  });
  it('en: Fehlertext, Status-Titel, Regeln, Pause-Text', () => {
    setLang('en');
    expect(onlineErrorText('not-found')).toBe('Room not found');
    expect(statusModel(view({ phase: 'waiting', role: 'host', code: 'K7QD' }), true).title).toBe('Waiting for opponent');
    expect(ruleLabels({ ...rules, setsMode: 1 })).toEqual(['Turbo', '1 set']);
    expect(pauseNote('online', view({}, { phase: 'reconnecting', reconnectLeft: 7 }))).toBe('Connection lost – 7 s left');
    expect(pauseNote('online', view({}, { phase: 'paused-remote', pauseRemote: 'focus' }))).toBe('Opponent paused (switched away) · Match ends automatically in 60 s · Your pause budget: 30 s');
  });
  it('en: kein deutscher Rest im Bildschirmtext', () => {
    setLang('en');
    const failures: OnlineFailure[] = ['not-found', 'full', 'no-direct', 'version', 'closed', 'other', 'unreachable'];
    const texts = [
      ...failures.map(onlineErrorText),
      ...ruleLabels(customRules), ...ruleLabels(rules),
      linkLabel('host')!, linkLabel('srflx')!,
      pauseNote('online', view({}, { phase: 'paused-remote', pauseRemote: 'menu' })),
      pauseNote('online', view({}, { phase: 'reconnecting', reconnectLeft: 3 })),
      ...(['waiting', 'connecting', 'found'] as const).flatMap(phase => {
        const m = statusModel(view({ phase, role: 'guest', code: 'K7QD', pairType: 'host' }), true);
        return [m.title, m.detail, ...m.rules.map(r => r.label)];
      }),
      endModel('online', view({ rematch: { mine: true } }, { phase: 'ended' })).rematchLabel,
      endModel('online', view({ error: 'closed' }, { phase: 'ended' })).note,
    ];
    for (const text of texts) expect(text, text).not.toMatch(GERMAN);
  });
});
