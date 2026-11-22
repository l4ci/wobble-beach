/**
 * Impressum und Datenschutzerklärung, deutsche und verbindliche Fassung (#1378). Einzige Quelle der Texte:
 * `pnpm gen:legal` erzeugt daraus public/impressum/ und public/datenschutz/. Format: siehe src/ui/legal/render.ts.
 * `PAGE_DE` sind die Texte rund um den Rechtstext (Rücklink, Sprachwechsel, Fußzeile).
 * Offene Punkte würden als `[PRÜFEN: …]` (oder `[Datum]`) im Text stehen; solange einer übrig ist, schlägt
 * tests/unit/ui/legal/open-points.test.ts fehl und der Text darf nicht nach main. Die englische Übersetzung in
 * en.ts folgt dem deutschen Text Abschnitt für Abschnitt.
 * Keine Imports: scripts/gen-legal.mjs lädt diese Datei direkt in Node.
 */

export const PAGE_DE = { home: 'Zum Spiel', other: 'English', nav: 'Rechtliches' };

export const IMPRESSUM_DE = `
# Impressum

## Angaben gemäß § 5 DDG

Volker Otto
Glashütter Kirchenweg 25
22851 Norderstedt
Deutschland

## Kontakt

Telefon: [+49 157 752 121 65](tel:+4915775212165)
E-Mail: [admin@volkerotto.net](mailto:admin@volkerotto.net)

## Verantwortlich für den Inhalt gemäß § 18 Abs. 2 MStV

Volker Otto, Anschrift wie oben

## Verbraucherstreitbeilegung

Ich bin nicht bereit und nicht verpflichtet, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.

## Haftung für Inhalte

Als Diensteanbieter bin ich nach § 7 Abs. 1 DDG für eigene Inhalte auf diesen Seiten nach den allgemeinen Gesetzen verantwortlich. Nach den Art. 4 bis 6 und 8 der Verordnung (EU) 2022/2065 (Digital Services Act) bin ich nicht verpflichtet, übermittelte oder gespeicherte fremde Informationen zu überwachen oder nach Umständen zu forschen, die auf eine rechtswidrige Tätigkeit hinweisen. Verpflichtungen zur Entfernung oder Sperrung von Informationen nach den allgemeinen Gesetzen bleiben unberührt. Eine Haftung ist erst ab dem Zeitpunkt der Kenntnis einer konkreten Rechtsverletzung möglich. Werden mir Rechtsverletzungen bekannt, entferne ich die betroffenen Inhalte umgehend.

## Haftung für Links

Diese Website enthält Links zu externen Websites Dritter, auf deren Inhalte ich keinen Einfluss habe. Für diese Inhalte ist der jeweilige Anbieter verantwortlich. Zum Zeitpunkt der Verlinkung waren keine Rechtsverstöße erkennbar. Werden mir Rechtsverletzungen bekannt, entferne ich die Links umgehend.

## Urheberrecht

Das Spiel, seine Grafiken, Texte und Klänge unterliegen dem deutschen Urheberrecht. Vervielfältigung, Bearbeitung und Verbreitung außerhalb der Grenzen des Urheberrechts brauchen meine schriftliche Zustimmung. Schriftarten: Luckiest Guy (Apache License 2.0) und Fredoka (SIL Open Font License 1.1), jeweils unter ihrer Open-Source-Lizenz.
`;

export const DATENSCHUTZ_DE = `
# Datenschutzerklärung

## 1. Verantwortlicher

Volker Otto, Glashütter Kirchenweg 25, 22851 Norderstedt, Deutschland
E-Mail: [admin@volkerotto.net](mailto:admin@volkerotto.net)

Ein Datenschutzbeauftragter ist nicht bestellt, weil keine gesetzliche Pflicht besteht.

## 2. Kurzfassung

Wobble Beach läuft ohne Konto. Auch ohne Konto hält der Server eine Kopie deines Profils unter einer zufälligen Geräte-ID (Abschnitt 4). Es gibt keine Werbung, kein Tracking, keine Analyse-Dienste und keine eingebetteten Inhalte Dritter. Schriftarten liegen auf meinem Server. Ich verarbeite personenbezogene Daten nur, soweit der Betrieb des Spiels es verlangt.

## 3. Aufruf der Website (Hosting und Server-Logs)

Beim Aufruf überträgt dein Browser technisch notwendige Daten: IP-Adresse, Zeitpunkt, angefragte Adresse, Statuscode und Angaben zum Browser. Der Server braucht diese Daten, um die Seite auszuliefern, Angriffe abzuwehren und Missbrauch zu begrenzen (Anfragelimits je IP-Adresse).

Das Anfrageprotokoll der Spiel-API enthält Routenmuster, Statuscode und Dauer, aber keine Adressen und keine Zugangsdaten. Die Website schreibt kein Zugriffsprotokoll. Die IP-Adresse nutzt der Server nur im Arbeitsspeicher, um Anfragen zu begrenzen. Die Protokolle der Anwendung enthalten keine Adressen und werden laufend überschrieben.

Rechtsgrundlage: Art. 6 Abs. 1 lit. f DSGVO. Mein berechtigtes Interesse ist der sichere und stabile Betrieb.

Hosting: Hetzner Online GmbH, Industriestr. 25, 91710 Gunzenhausen, Deutschland. Serverstandort: Helsinki, Finnland. Mit Hetzner besteht ein Vertrag zur Auftragsverarbeitung nach Art. 28 DSGVO.

## 4. Speicher in deinem Browser

Das Spiel legt Spielstand, Profil, Einstellungen und Wiederholungen im lokalen Speicher deines Browsers ab. Du kannst sie jederzeit in den Browser-Einstellungen löschen.

Auch ohne Konto hält der Server eine Kopie von Profil, Statistiken und Serien unter einer zufälligen Geräte-ID. An der Kopie hängen keine E-Mail-Adresse und kein Name, außer du hast einen als Profilnamen eingetragen. Sie dient dazu, deinen Spielstand wiederherzustellen und Online-Partien fair zu halten. Rechtsgrundlage: Art. 6 Abs. 1 lit. f DSGVO. Löschst du den Speicher deines Browsers, ist die Verbindung zu dieser Kopie getrennt.

Wenn du dich anmeldest, setzt der Server zwei Cookies. Während der Anmeldung gilt ein Anmelde-Cookie so lange wie der Anmeldelink. Danach hält dich ein Sitzungs-Cookie angemeldet, höchstens 30 Tage und 7 Tage ohne Nutzung. Die Cookies dienen nur dazu, dich anzumelden und angemeldet zu halten.

Speicher im Browser und Cookies sind für den von dir gewünschten Dienst unbedingt erforderlich (§ 25 Abs. 2 Nr. 2 TDDDG). Eine Einwilligung ist deshalb nicht nötig, und es gibt kein Cookie-Banner.

## 5. Konto und Anmeldung per E-Mail

Ein Konto ist freiwillig. Wenn du eines anlegst, speichere ich:

- deine E-Mail-Adresse,
- eine interne Konto-ID und die Rolle des Kontos,
- Metadaten zu Anmeldelinks und Sitzungen,
- den Zeitpunkt deiner letzten Nutzung und den des Besuchs davor,
- die mit dem Konto verknüpften Spieldaten (Spielstand, Sammlung, Käufe mit Spielwährung, Quests, Partieergebnisse und Wertung).

Zur Anmeldung schicke ich dir eine E-Mail mit einem Link und einem Code. Beide gelten 15 Minuten und nur einmal. Die E-Mail-Adresse nutze ich nur für die Anmeldung und für Nachrichten, die dein Konto betreffen. Einen Newsletter gibt es nicht.

Rechtsgrundlage: Art. 6 Abs. 1 lit. b DSGVO (Nutzungsvertrag über das Konto).

E-Mail-Versand: Die Anmeldemails versendet Resend (Plus Five Five, Inc., 2261 Market Street #5039, San Francisco, CA 94114, USA) als Auftragsverarbeiter. Dabei werden deine E-Mail-Adresse und der Inhalt der Anmeldemail in die USA übermittelt. Grundlage der Übermittlung: die Zertifizierung nach dem EU-U.S. Data Privacy Framework (Art. 45 DSGVO) und zusätzlich Standardvertragsklauseln (Art. 46 Abs. 2 lit. c DSGVO). Resend speichert die Versanddaten für die Laufzeit des Vertrags und löscht sie spätestens 90 Tage nach dessen Ende.

## 6. Online-Spiele

Für Online-Partien vermittelt mein Server die Verbindung zwischen den Spielern. Die Partie selbst läuft, wenn möglich, direkt zwischen den beiden Browsern (WebRTC). Dabei erfährt das Gerät deines Gegners technisch bedingt deine IP-Adresse. Ist eine direkte Verbindung nicht möglich, läuft der Verkehr über einen Relay-Server auf meinem Server; dann sieht der Gegner nur dessen Adresse.

Für gewertete Partien speichert der Server das Ergebnis, eine Prüfsumme und Prüfwerte des Spielverlaufs, um das Ergebnis zu prüfen und Betrug zu verhindern. Ein Protokoll deiner Eingaben speichert er nicht.

Rechtsgrundlage: Art. 6 Abs. 1 lit. b DSGVO; für die Betrugsabwehr Art. 6 Abs. 1 lit. f DSGVO.

## 7. Rangliste und Profilname

Wenn du an gewerteten Online-Duellen teilnimmst, erscheinen dein Profilname, dein Aussehen im Spiel und deine Wertung in der öffentlichen Rangliste. Wähle einen Namen, der dich nicht identifiziert, wenn du nicht erkannt werden willst. In den Profileinstellungen kannst du die Anzeige in der Rangliste abschalten.

Rechtsgrundlage: Art. 6 Abs. 1 lit. b DSGVO.

## 8. Geteilte Wiederholungen

Wenn du eine Wiederholung teilst, lädst du sie auf meinen Server. Jeder mit dem Link kann sie ansehen. Sie enthält die Profilnamen und das Aussehen der beteiligten Spieler. Der Server speichert sie 30 Tage, danach wird sie gelöscht.

## 9. Speicherdauer

- Kontodaten: bis du das Konto löschst.
- Anmeldelinks und abgelaufene Sitzungen: werden nach Ablauf technisch bereinigt.
- Server-Logs: Es gibt kein Zugriffsprotokoll; die Protokolle der Anwendung enthalten keine Adressen und werden laufend überschrieben.
- Sicherungen: Datenbank-Sicherungen vor Updates werden nach 14 Tagen gelöscht. Der Hoster bewahrt tägliche Sicherungen des Servers 7 Tage auf. Das Löschprotokoll (Abschnitt 10) sorgt dafür, dass eine eingespielte Sicherung ein gelöschtes Konto nicht zurückbringt.

## 10. Konto löschen

Du kannst dein Konto im Spiel selbst löschen. Dafür bestätigst du die Löschung über einen frischen Anmeldelink. Gelöscht werden das Konto, alle Sitzungen, offene Anmeldelinks und die verknüpften Spieldaten. Eine geteilte Wiederholung bleibt bis zum Ende ihrer 30 Tage abrufbar, auch nach der Kontolöschung. Auf Anfrage entferne ich sie früher. Ich führe ein Löschprotokoll, damit eine eingespielte Sicherung gelöschte Konten nicht wiederherstellt. Es enthält die interne Konto-ID und Hashwerte der Geräteschlüssel, keine E-Mail-Adresse und keine Spieldaten.

## 11. Empfänger

Deine Daten erhalten nur die genannten Auftragsverarbeiter (Hosting, E-Mail-Versand). Ich verkaufe keine Daten und gebe sie nicht zu Werbezwecken weiter.

## 12. Deine Rechte

Du hast das Recht auf Auskunft (Art. 15 DSGVO), Berichtigung (Art. 16), Löschung (Art. 17), Einschränkung der Verarbeitung (Art. 18) und Datenübertragbarkeit (Art. 20).

**Widerspruch (Art. 21 DSGVO):** Soweit ich Daten auf Grundlage von Art. 6 Abs. 1 lit. f DSGVO verarbeite, kannst du aus Gründen, die sich aus deiner besonderen Situation ergeben, jederzeit widersprechen.

Schreib dafür an [admin@volkerotto.net](mailto:admin@volkerotto.net).

Du kannst dich außerdem bei einer Aufsichtsbehörde beschweren (Art. 77 DSGVO). Für mich zuständig ist das Unabhängige Landeszentrum für Datenschutz Schleswig-Holstein (ULD), Holstenstraße 98, 24103 Kiel.

## 13. Pflicht zur Angabe

Du musst keine Daten angeben, um zu spielen. Für ein Konto ist eine E-Mail-Adresse nötig; ohne sie kann ich kein Konto anlegen.

## 14. Kinder

Wobble Beach richtet sich nicht an Kinder unter 16 Jahren. Bist du jünger, frag deine Eltern, bevor du ein Konto anlegst. Ohne Konto kannst du immer spielen.

## 15. Automatisierte Entscheidungen

Es gibt keine automatisierte Entscheidungsfindung im Sinne von Art. 22 DSGVO.

## 16. Änderungen

Ich passe diese Erklärung an, wenn sich das Spiel oder die Rechtslage ändert. Es gilt die Fassung auf dieser Seite. Stand: 22. November 2026.
`;
