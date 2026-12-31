// Imprint and privacy pages (#1378): URLs per language, the safe markdown subset and German/English parity.
import { PLAYTEST_COMMENT_MAX } from '@wobble/shared/protocol';
import { describe, expect, it } from 'vitest';
import { openPoints, renderLegal } from '../../../../src/ui/legal/render';
import { LEGAL_PAGES, legalHref, legalPageHtml } from '../../../../src/ui/legal/pages';

describe('legalHref', () => {
  it('sends German to the binding German pages and every other language to the English ones', () => {
    expect(legalHref('de', 'imprint')).toBe('/impressum/');
    expect(legalHref('de', 'privacy')).toBe('/datenschutz/');
    for (const lang of ['en', 'es', 'it', 'fr', 'pl', 'tr', 'da']) {
      expect(legalHref(lang, 'imprint')).toBe('/imprint/');
      expect(legalHref(lang, 'privacy')).toBe('/privacy/');
    }
  });
});

describe('renderLegal', () => {
  it('turns the heading levels into real headings', () => {
    expect(renderLegal('# Title\n\n## Section\n\n### Sub')).toBe('<h1>Title</h1><h2>Section</h2><h3>Sub</h3>');
  });

  it('keeps the line breaks of an address block inside one paragraph', () => {
    expect(renderLegal('Street 1\n12345 Town')).toBe('<p>Street 1<br>12345 Town</p>');
  });

  it('renders lists, bold text and mail, phone, web and site links as real links', () => {
    expect(renderLegal('- **a**\n- b')).toBe('<ul><li><strong>a</strong></li><li>b</li></ul>');
    expect(renderLegal('[m](mailto:x@example.org) [p](tel:+491) [w](https://example.org) [s](/privacy/)')).toBe(
      '<p><a href="mailto:x@example.org">m</a> <a href="tel:+491">p</a> <a href="https://example.org" rel="noopener noreferrer">w</a> <a href="/privacy/">s</a></p>');
  });

  it('escapes HTML and drops unsafe link targets', () => {
    expect(renderLegal('<script>x</script> [a](javascript:alert(1))')).toBe('<p>&lt;script&gt;x&lt;/script&gt; a</p>');
  });

  it('marks every open point visibly', () => {
    expect(renderLegal('Text [PRÜFEN: Frist.] und [Datum]')).toBe(
      '<p>Text <mark class="legal-open">[PRÜFEN: Frist.]</mark> und <mark class="legal-open">[Datum]</mark></p>');
    expect(openPoints('a [PRÜFEN: eins] b [PRÜFEN: zwei] [Datum]')).toEqual(['[PRÜFEN: eins]', '[PRÜFEN: zwei]', '[Datum]']);
  });
});

describe('legal pages', () => {
  const pages = [LEGAL_PAGES.de.imprint, LEGAL_PAGES.de.privacy, LEGAL_PAGES.en.imprint, LEGAL_PAGES.en.privacy];

  it('serve each page on its own stable path', () => {
    expect(pages.map(p => p.path)).toEqual(['/impressum/', '/datenschutz/', '/imprint/', '/privacy/']);
  });

  it('give every page exactly one h1 and section headings', () => {
    for (const page of pages) {
      const html = legalPageHtml(page);
      expect(html.match(/<h1[ >]/g)).toHaveLength(1);
      expect(html).toMatch(/<h2>/);
    }
  });

  it('keep the open points of the English translation at the same count as the German text', () => {
    for (const kind of ['imprint', 'privacy'] as const) {
      expect(openPoints(LEGAL_PAGES.en[kind].source)).toHaveLength(openPoints(LEGAL_PAGES.de[kind].source).length);
    }
  });

  it('mark the English pages as a translation of the governing German text, and only them', () => {
    expect(legalPageHtml(LEGAL_PAGES.en.privacy)).toContain('class="legal-notice"');
    expect(legalPageHtml(LEGAL_PAGES.de.privacy)).not.toContain('class="legal-notice"');
  });

  it('put the legal text in a main landmark', () => {
    for (const page of pages) expect(legalPageHtml(page)).toMatch(/<main class="legal">[\s\S]*<h1>[\s\S]*<\/main>/);
  });

  it('link each page to its other-language version and to the other legal page', () => {
    const html = legalPageHtml(LEGAL_PAGES.de.imprint);
    expect(html).toContain('href="/imprint/"');
    expect(html).toContain('href="/datenschutz/"');
  });

  it.each([
    ['de', ['Kopie deines Profils ohne Konto: bis sich dein Gerät 30 Tage', 'Besuchszählung: 90 Tage', 'Verbindungsergebnisse: 30 Tage']],
    ['en', ['has not contacted the server for 30 days', 'Visit count: 90 days', 'connection results: 30 days']],
  ] as const)('lists the periods of guest copy, visit count and connection results in %s (#3157)', (lang, lines) => {
    for (const line of lines) expect(LEGAL_PAGES[lang].privacy.source).toContain(line);
  });

  it.each(['de', 'en'] as const)('names the random player number and its unlinked retention in %s', lang => {
    const section = (number: number) => LEGAL_PAGES[lang].privacy.source.split(`## ${number}. `)[1].split('\n## ')[0];
    const stored = section(5), deleted = section(12);
    if (lang === 'de') {
      expect(stored).toContain('zufällig vergebene Spielernummer');
      expect(deleted).toMatch(/bloße Spielernummer[\s\S]*ohne Verknüpfung[\s\S]*nicht erneut vergeben/);
    } else {
      expect(stored).toContain('randomly assigned player number');
      expect(deleted).toMatch(/bare player number[\s\S]*linked to nothing[\s\S]*so that it is not issued again/);
    }
  });

  it.each(['de', 'en'] as const)('2365 describes the public profile, how to make it private and what deletion removes in %s', lang => {
    const section = (number: number) => LEGAL_PAGES[lang].privacy.source.split(`## ${number}. `)[1].split('\n## ')[0];
    const board = section(7), online = section(6), replays = section(8), deleted = section(12);
    if (lang === 'de') {
      expect(board).toMatch(/öffentliches Profil/);
      for (const shown of ['Level', 'Wertung', 'Rang', 'Partien', 'Siegquote', 'Siegesserie', 'Online-Siege', 'Schmetterbälle', 'Spielzeit', 'Aussehen']) expect(board).toContain(shown);
      expect(board).toMatch(/„Privat“[\s\S]*wie eine unbekannte Adresse/);
      expect(online).toContain('öffentliche ID');
      expect(replays).toContain('öffentliche ID');
      // Private does not stop the sending (maintainer decision on #2365, option 2).
      expect(online).toMatch(/„Privat“[\s\S]*trotzdem mitgeschickt/);
      expect(replays).toMatch(/private Profile[\s\S]*„Öffentlich“, führen auch ältere Wiederholungen zu deinem Profil[\s\S]*nicht nachträglich entfernen/);
      expect(deleted).toMatch(/öffentlichen? ID[\s\S]*Aussehen[\s\S]*nicht gefunden/);
      expect(board).not.toContain('dein Aussehen im Spiel zeigt die Rangliste nicht');
    } else {
      expect(board).toMatch(/public profile/);
      for (const shown of ['level', 'rating', 'rank', 'matches', 'win rate', 'best streak', 'online wins', 'smashes', 'play time', 'look']) expect(board).toContain(shown);
      expect(board).toMatch(/“Private”[\s\S]*like an unknown address/);
      expect(online).toContain('public ID');
      expect(replays).toContain('public ID');
      expect(online).toMatch(/“Private”: the public ID is sent all the same/);
      expect(replays).toMatch(/private profiles[\s\S]*“Public”, older replays lead to your profile too[\s\S]*cannot be removed afterwards/);
      expect(deleted).toMatch(/public ID[\s\S]*look[\s\S]*not found/);
      expect(board).not.toContain('or your look in the game');
    }
  });

  it.each(['de', 'en'] as const)('2467 describes friends and the board everyone can read in %s', lang => {
    const section = (number: number) => LEGAL_PAGES[lang].privacy.source.split(`## ${number}. `)[1].split('\n## ')[0];
    const stored = section(5), board = section(7), deleted = section(12);
    if (lang === 'de') {
      expect(stored).toContain('Freundschaften');
      expect(board).toMatch(/ersten 100, sieht jeder[\s\S]*auch ohne Konto/);
      expect(board).not.toContain('alle angemeldeten Spieler');
      expect(board).toMatch(/Länder- oder Kontinentrangliste[\s\S]*ohne Konto auf/);
      expect(board).toContain('„Öffentlich“, „Freunde“ oder „Privat“');
      expect(board).toMatch(/Freundschaftsanfrage[\s\S]*Zeitpunkt/);
      expect(board).toContain('„Freundschaftsanfragen erlauben“');
      expect(board).toMatch(/Steht es auf „Freunde“[\s\S]*nur du und deine Freunde/);
      expect(board).toMatch(/In deiner Freundesliste[\s\S]*Das gilt auch, wenn ein Profil auf „Freunde“ oder „Privat“ steht/);
      // #2485: the server deletes a decline when its 30-day cooldown ends.
      expect(board).toMatch(/30 Tage lang kann der Absender[\s\S]*Innerhalb etwa einer Stunde nach Ablauf dieser 30 Tage löscht der Server die Ablehnung/);
      expect(board).not.toContain('bleibt gespeichert, bis');
      expect(section(4)).toContain('außer dein Profil steht auf „Freunde“ oder „Privat“');
      expect(deleted).toMatch(/Freundschaften[\s\S]*Freundschaftsanfragen/);
    } else {
      expect(stored).toContain('friendships');
      expect(board).toMatch(/first 100, anyone[\s\S]*also without an account/);
      expect(board).not.toContain('all signed-in players');
      expect(board).toMatch(/country or continent leaderboard[\s\S]*without an account, the game sends/);
      expect(board).toContain('“Public”, “Friends” or “Private”');
      expect(board).toMatch(/friend request[\s\S]*time/);
      expect(board).toContain('“Allow friend requests”');
      expect(board).toMatch(/If it is set to “Friends”[\s\S]*only by you and your friends/);
      expect(board).toMatch(/In your friends list[\s\S]*This also applies if a profile is set to “Friends” or “Private”/);
      // #2485: the server deletes a decline when its 30-day cooldown ends.
      expect(board).toMatch(/for 30 days the sender[\s\S]*Within about one hour after these 30 days end, the server deletes the decline/);
      expect(board).not.toContain('stays stored until');
      expect(section(4)).toContain('unless your profile is set to “Friends” or “Private”');
      expect(deleted).toMatch(/friendships[\s\S]*friend requests/);
    }
  });

  it.each(['de', 'en'] as const)('2982 describes the playtest votes, their limits and how to delete one in %s', lang => {
    const source = LEGAL_PAGES[lang].privacy.source, section = (number: number) => source.split(`## ${number}. `)[1].split('\n## ')[0];
    const votes = section(9), kept = section(11);
    expect(votes).toContain(String(PLAYTEST_COMMENT_MAX));
    if (lang === 'de') {
      expect(votes).toMatch(/zufällige Nummer[\s\S]*Name, Konto und IP-Adresse speichere ich nicht dazu[\s\S]*löscht jede Bewertung 90 Tage nach ihrer letzten Änderung[\s\S]*leere den Kommentar[\s\S]*löscht deine Bewertungen zu allen Einstellungen/);
      expect(votes).toMatch(/welche Einstellung der Spielzüge du bewertet hast[\s\S]*jedes Gerät einmal je Einstellung/); // #3065
      expect(kept).toContain('Bewertungen aus dem Playtest: 90 Tage nach der letzten Änderung.');
    } else {
      expect(votes).toMatch(/random number[\s\S]*I do not store your name, account or IP address with it[\s\S]*deletes each rating 90 days after its last change[\s\S]*clear the comment[\s\S]*deletes your ratings for all settings/);
      expect(votes).toMatch(/which setting of the moves you rated[\s\S]*each device counts once per setting/); // #3065
      expect(kept).toContain('Playtest ratings: 90 days after the last change.');
    }
  });

  it.each(['de', 'en'] as const)('3096 names the feedback, the choice of the sender, the technical data, the replay with all names and the 180 days in %s', lang => {
    const source = LEGAL_PAGES[lang].privacy.source, section = (number: number) => source.split(`## ${number}. `)[1].split('\n## ')[0];
    const feedback = section(10), kept = section(11), deleted = section(12);
    if (lang === 'de') {
      expect(feedback).toMatch(/höchstens 1\.000 Zeichen[\s\S]*Vorausgewählt ist „Anonym“[\s\S]*weder deine Anmeldung noch deinen Geräteschlüssel[\s\S]*keine anonyme Auswahl[\s\S]*Spielst du ohne Konto, speichert er ihn ohne Konto[\s\S]*ohne Konto auf die volle Stunde abgerundet[\s\S]*Spielversion, Browser und Betriebssystem, Geräteart, Bildschirmgröße, Sprache[\s\S]*unveränderte Kopie der Wiederholung[\s\S]*Namen und das Aussehen aller Spieler[\s\S]*nie deinen Text und keine Adressen[\s\S]*nach 180 Tagen[\s\S]*Daran kann man dich erkennen, auch wenn du beim Senden nicht mehr angemeldet bist[\s\S]*auch nach der Löschung deines Kontos/);
      expect(feedback).toMatch(/fragt das Formular den Server nur[\s\S]*anonymen Nachricht auf die volle Stunde abgerundet[\s\S]*statt „Anonym“ deinen Namen wählst/); expect(feedback).not.toContain('Local Storage');
      expect(kept).toMatch(/Fehlerberichte mit ihren Wiederholungen: 180 Tage/); expect(deleted).toContain('mit dem Konto gesendeten Nachrichten (Abschnitt 10)');
    } else {
      expect(feedback).toMatch(/at most 1,000 characters[\s\S]*"Anonymous" is preselected[\s\S]*neither your sign-in nor your device key[\s\S]*no anonymous choice[\s\S]*play without an account, it stores the report without one[\s\S]*rounded down to the full hour without an account[\s\S]*game version, browser and operating system, type of device, screen size, language[\s\S]*unchanged copy of the replay[\s\S]*names and the look of all players[\s\S]*never your text and no addresses[\s\S]*after 180 days[\s\S]*You can be recognised by this, even if you are no longer signed in[\s\S]*stays stored after you delete your account/);
      expect(feedback).toMatch(/it only asks the server[\s\S]*rounded down to the full hour for an anonymous message[\s\S]*choose your name instead of "Anonymous"/); expect(feedback).not.toContain('local storage');
      expect(kept).toMatch(/bug reports with their replays: 180 days/); expect(deleted).toContain('messages you sent with the account (section 10)');
    }
  });

  it('name what the game stores in the privacy text', () => {
    for (const lang of ['de', 'en'] as const) {
      const text = LEGAL_PAGES[lang].privacy.source;
      for (const word of lang === 'de' ? ['E-Mail-Adresse', 'Sitzungs-Cookie', 'Speicher deines Browsers', 'Resend', 'Hetzner'] : ['e-mail address', 'session cookie', 'browser storage', 'Resend', 'Hetzner']) {
        expect(text).toContain(word);
      }
    }
  });
});
