/**
 * Impressum und Datenschutzerklärung, deutsche und verbindliche Fassung (#1378). Einzige Quelle der Texte:
 * `pnpm gen:legal` erzeugt daraus public/impressum/ und public/datenschutz/. Format: siehe src/ui/legal/render.ts.
 * `PAGE_DE` sind die Texte rund um den Rechtstext (Rücklink, Sprachwechsel, Fußzeile).
 * Offene Punkte stehen als `[PRÜFEN: …]` (und `[Datum]`) im Text; solange einer übrig ist, schlägt
 * tests/unit/ui/legal/open-points.test.ts fehl und der Text darf nicht nach main. Die englische Übersetzung in
 * en.ts trägt dieselben Marker an denselben Stellen.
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

[PRÜFEN: Umsatzsteuer-Identifikationsnummer nach § 27a UStG, falls vorhanden. Ohne USt-IdNr. entfällt die Angabe.]

## Verbraucherstreitbeilegung

Ich bin nicht bereit und nicht verpflichtet, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.

## Haftung für Inhalte

Als Diensteanbieter bin ich nach § 7 Abs. 1 DDG für eigene Inhalte auf diesen Seiten nach den allgemeinen Gesetzen verantwortlich. Nach den Art. 4 bis 6 und 8 der Verordnung (EU) 2022/2065 (Digital Services Act) bin ich nicht verpflichtet, übermittelte oder gespeicherte fremde Informationen zu überwachen oder nach Umständen zu forschen, die auf eine rechtswidrige Tätigkeit hinweisen. Verpflichtungen zur Entfernung oder Sperrung von Informationen nach den allgemeinen Gesetzen bleiben unberührt. Eine Haftung ist erst ab dem Zeitpunkt der Kenntnis einer konkreten Rechtsverletzung möglich. Werden mir Rechtsverletzungen bekannt, entferne ich die betroffenen Inhalte umgehend.

## Haftung für Links

Diese Website enthält Links zu externen Websites Dritter, auf deren Inhalte ich keinen Einfluss habe. Für diese Inhalte ist der jeweilige Anbieter verantwortlich. Zum Zeitpunkt der Verlinkung waren keine Rechtsverstöße erkennbar. Werden mir Rechtsverletzungen bekannt, entferne ich die Links umgehend.

## Urheberrecht

Das Spiel, seine Grafiken, Texte und Klänge unterliegen dem deutschen Urheberrecht. Vervielfältigung, Bearbeitung und Verbreitung außerhalb der Grenzen des Urheberrechts brauchen meine schriftliche Zustimmung. Schriftarten: Luckiest Guy und Fredoka, jeweils unter ihrer Open-Source-Lizenz [PRÜFEN: Lizenznamen aus \`src/styles/fonts/\` übernehmen].
`;

export const DATENSCHUTZ_DE = `
# Datenschutzerklärung

## 1. Verantwortlicher

Volker Otto, Glashütter Kirchenweg 25, 22851 Norderstedt, Deutschland
E-Mail: [admin@volkerotto.net](mailto:admin@volkerotto.net)

Ein Datenschutzbeauftragter ist nicht bestellt, weil keine gesetzliche Pflicht besteht.

## 2. Kurzfassung

Wobble Beach läuft ohne Konto. Es gibt keine Werbung, kein Tracking, keine Analyse-Dienste und keine eingebetteten Inhalte Dritter. Schriftarten liegen auf meinem Server. Ich verarbeite personenbezogene Daten nur, soweit der Betrieb des Spiels es verlangt.

## 3. Aufruf der Website (Hosting und Server-Logs)

Beim Aufruf überträgt dein Browser technisch notwendige Daten: IP-Adresse, Zeitpunkt, angefragte Adresse, Statuscode und Angaben zum Browser. Der Server braucht diese Daten, um die Seite auszuliefern, Angriffe abzuwehren und Missbrauch zu begrenzen (Anfragelimits je IP-Adresse).

Das Anfrageprotokoll der Spiel-API enthält Routenmuster, Statuscode und Dauer, aber keine Adressen und keine Zugangsdaten. [PRÜFEN: Speichert der Edge-Proxy (Caddy) Zugriffslogs mit IP-Adresse, und wie lange? Frist hier nennen.]

Rechtsgrundlage: Art. 6 Abs. 1 lit. f DSGVO. Mein berechtigtes Interesse ist der sichere und stabile Betrieb.

Hosting: Hetzner Online GmbH, Industriestr. 25, 91710 Gunzenhausen, Deutschland. [PRÜFEN: Serverstandort.] Mit Hetzner besteht ein Vertrag zur Auftragsverarbeitung nach Art. 28 DSGVO. [PRÜFEN: Vertrag ist abgeschlossen.]

## 4. Speicher in deinem Browser

Das Spiel legt Spielstand, Profil, Einstellungen und Wiederholungen im lokalen Speicher deines Browsers ab. Diese Daten bleiben auf deinem Gerät, solange du kein Konto verbindest. [PRÜFEN: Laut docs/accounts.md:53 gibt es eine Cloud-Sicherung eines Gastgeräts (Spielstände je Gerät auf dem Server, packages/server/migrations/001_init.sql); klären, ob ein Gerät ohne Konto Daten hochlädt.] Du kannst sie jederzeit in den Browser-Einstellungen löschen.

Wenn du dich anmeldest, setzt der Server ein Sitzungs-Cookie. Es dient nur dazu, dich angemeldet zu halten. [PRÜFEN: Der Code setzt zwei Cookies: \`wobble_session\` (höchstens 30 Tage, 7 Tage ohne Nutzung) und während der Anmeldung \`__Secure-wobble_login\` für die Laufzeit des Anmeldelinks (packages/server/src/routes/accounts.ts:81).]

Beides ist für den von dir gewünschten Dienst unbedingt erforderlich (§ 25 Abs. 2 Nr. 2 TDDDG). Eine Einwilligung ist deshalb nicht nötig, und es gibt kein Cookie-Banner.

## 5. Konto und Anmeldung per E-Mail

Ein Konto ist freiwillig. Wenn du eines anlegst, speichere ich:

- deine E-Mail-Adresse,
- eine interne Konto-ID und die Rolle des Kontos,
- Metadaten zu Anmeldelinks und Sitzungen,
- den Zeitpunkt deiner letzten Nutzung und den des Besuchs davor,
- die mit dem Konto verknüpften Spieldaten (Spielstand, Sammlung, Käufe mit Spielwährung, Quests, Ranglistenwerte). [PRÜFEN: Eine Ranglistentabelle gibt es noch nicht (M02); gespeichert werden Partieergebnisse.]

Zur Anmeldung schicke ich dir eine E-Mail mit einem Link und einem Code. Beide gelten 15 Minuten und nur einmal. Die E-Mail-Adresse nutze ich nur für die Anmeldung und für Nachrichten, die dein Konto betreffen. Einen Newsletter gibt es nicht.

Rechtsgrundlage: Art. 6 Abs. 1 lit. b DSGVO (Nutzungsvertrag über das Konto).

E-Mail-Versand: Die Anmeldemails versendet Resend (Resend, Inc., USA [PRÜFEN: genaue Firma und Anschrift]) als Auftragsverarbeiter. Dabei werden deine E-Mail-Adresse und der Inhalt der Anmeldemail in die USA übermittelt. Grundlage der Übermittlung: [PRÜFEN: Zertifizierung nach dem EU-U.S. Data Privacy Framework (Art. 45 DSGVO) oder Standardvertragsklauseln (Art. 46 Abs. 2 lit. c DSGVO); Aufbewahrungsfrist der Versandprotokolle bei Resend nennen].

## 6. Online-Spiele

Für Online-Partien vermittelt mein Server die Verbindung zwischen den Spielern. Die Partie selbst läuft, wenn möglich, direkt zwischen den beiden Browsern (WebRTC). Dabei erfährt das Gerät deines Gegners technisch bedingt deine IP-Adresse. Ist eine direkte Verbindung nicht möglich, läuft der Verkehr über einen Relay-Server auf meinem Server; dann sieht der Gegner nur dessen Adresse.

Für gewertete Partien speichert der Server das Ergebnis und ein Protokoll der Eingaben, um das Ergebnis zu prüfen und Betrug zu verhindern. [PRÜFEN: Die Tabellen speichern Ticket, Ergebnis, Prüfsumme und Digests; das Eingabeprotokoll wird nachgerechnet, eine Spalte dafür gibt es nicht (packages/server/migrations/019_match_verification.sql, 020_match_endings.sql).]

Rechtsgrundlage: Art. 6 Abs. 1 lit. b DSGVO; für die Betrugsabwehr Art. 6 Abs. 1 lit. f DSGVO.

## 7. Rangliste und Profilname

Wenn du an gewerteten Online-Duellen teilnimmst, erscheinen dein Profilname, dein Aussehen im Spiel und deine Wertung in der öffentlichen Rangliste. Wähle einen Namen, der dich nicht identifiziert, wenn du nicht erkannt werden willst. In den Profileinstellungen kannst du [PRÜFEN: Sichtbarkeit in der Rangliste abschalten, sobald M02 das bietet; sonst Satz streichen].

Rechtsgrundlage: Art. 6 Abs. 1 lit. b DSGVO.

## 8. Geteilte Wiederholungen

Wenn du eine Wiederholung teilst, lädst du sie auf meinen Server. Jeder mit dem Link kann sie ansehen. Sie enthält die Profilnamen und das Aussehen der beteiligten Spieler. [PRÜFEN: Speicherdauer geteilter Wiederholungen.]

## 9. Speicherdauer

- Kontodaten: bis du das Konto löschst.
- Anmeldelinks und abgelaufene Sitzungen: werden nach Ablauf technisch bereinigt.
- Server-Logs: [PRÜFEN: Frist, z. B. 14 Tage].
- Sicherungen: [PRÜFEN: Backup-Zyklus und Frist, nach der gelöschte Konten auch aus Sicherungen verschwinden].

## 10. Konto löschen

Du kannst dein Konto im Spiel selbst löschen. Dafür bestätigst du die Löschung über einen frischen Anmeldelink. Gelöscht werden das Konto, alle Sitzungen, offene Anmeldelinks und die verknüpften Spieldaten. [PRÜFEN: Eine geteilte Wiederholung bleibt nach der Kontolöschung bis zu ihrem Ablauf nach 30 Tagen abrufbar (docs/replays.md:35).] Ich führe ein Löschprotokoll ohne Klardaten, damit eine eingespielte Sicherung gelöschte Konten nicht wiederherstellt. [PRÜFEN: Das Journal enthält die Konto-ID (UUID) im Klartext und SHA-256-Hashes der Geräte-Geheimnisse, keine E-Mail und keine Spieldaten (packages/server/src/deletion-journal.ts:5).] [PRÜFEN: Inhalt des Löschjournals genau beschreiben.]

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

[PRÜFEN: Mindestalter für Konten. Die Kontoverarbeitung stützt sich auf Vertrag, nicht auf Einwilligung, deshalb greift Art. 8 DSGVO nicht direkt. Verträge mit Minderjährigen brauchen aber in der Regel die Zustimmung der Eltern. Vorschlag: „Ein Konto darfst du ab 16 Jahren anlegen, darunter nur mit Zustimmung deiner Eltern. Ohne Konto kannst du immer spielen."]

## 15. Automatisierte Entscheidungen

Es gibt keine automatisierte Entscheidungsfindung im Sinne von Art. 22 DSGVO. [PRÜFEN: Falls ein automatischer Ausschluss aus der Rangliste bei Betrugsverdacht kommt, hier beschreiben und einen Kontaktweg nennen.]

## 16. Änderungen

Ich passe diese Erklärung an, wenn sich das Spiel oder die Rechtslage ändert. Es gilt die Fassung auf dieser Seite. Stand: [Datum].
`;
