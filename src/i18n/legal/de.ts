/**
 * Imprint and privacy policy, German and binding version (#1378). Single source of the texts:
 * `pnpm gen:legal` renders public/impressum/ and public/datenschutz/ from it. Format: see src/ui/legal/render.ts.
 * `PAGE_DE` are the texts around the legal text (back link, language switch, footer).
 * Open points would stand as `[PRÜFEN: …]` (or `[Datum]`) in the text; while any is left,
 * tests/unit/ui/legal/open-points.test.ts fails and the text must not go to main. The English translation in
 * en.ts follows the German text section by section.
 * No imports: scripts/gen-legal.mjs loads this file directly in Node.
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

Wobble Beach läuft ohne Konto. Auch ohne Konto hält der Server eine Kopie deines Profils, verknüpft mit einem zufälligen Geräteschlüssel (Abschnitt 4). Es gibt keine Werbung, kein Tracking über andere Websites, keine Analyse-Dienste Dritter und keine eingebetteten Inhalte Dritter. Besuche zähle ich selbst auf meinem Server (Abschnitt 3). Schriftarten liegen auf meinem Server. Ich verarbeite personenbezogene Daten nur, soweit der Betrieb des Spiels es verlangt.

## 3. Aufruf der Website (Hosting und Server-Logs)

Beim Aufruf überträgt dein Browser technisch notwendige Daten: IP-Adresse, Zeitpunkt, angefragte Adresse, Statuscode und Angaben zum Browser. Der Server braucht diese Daten, um die Seite auszuliefern, Angriffe abzuwehren und Missbrauch zu begrenzen (Anfragelimits je IP-Adresse).

Das Anfrageprotokoll der Spiel-API enthält Routenmuster, Statuscode, Dauer, die Version des Spiels und, wenn du angemeldet bist, eine gekürzte Kennung deiner Sitzung, aber keine Adressen und keine Zugangsdaten. Scheitert eine Online-Verbindung, hält das Protokoll den Grund, den Browser und technische Angaben zum Verbindungsaufbau fest, ebenfalls ohne Adressen. Die Website schreibt kein Zugriffsprotokoll. Die IP-Adresse nutzt der Server nur im Arbeitsspeicher, um Anfragen zu begrenzen. Die Protokolle der Anwendung enthalten im normalen Betrieb keine Adressen. Nur bei einem Fehler kann der Webserver IP-Adresse, Zeitpunkt und angefragte Adresse festhalten. Alle Protokolle werden laufend überschrieben.

Rechtsgrundlage: Art. 6 Abs. 1 lit. f DSGVO. Mein berechtigtes Interesse ist der sichere und stabile Betrieb.

Besuchszählung: Um zu sehen, wie das Spiel genutzt wird, zählt mein Server die Besuche selbst. Beim Laden der Seite erzeugt das Spiel eine Zufallsnummer. Sie bleibt nur im Arbeitsspeicher der Seite und ist weg, wenn du die Seite schließt oder neu lädst; dafür nutzt das Spiel weder Cookies noch den Speicher des Browsers. Der Server speichert zu dieser Nummer: Beginn und letzte Aktivität des Besuchs, den Namen der Website, von der du kommst (ohne die genaue Adresse, und nur, wenn dein Browser ihn mitschickt), den Pfad der aufgerufenen Seite (ohne Zusätze nach „?“ oder „#“), welche Art von Partie du beginnst und beendest und ob in diesem Besuch ein Konto zum ersten Mal aktiviert wird. IP-Adresse, Browser, Gerät und Konto speichert er nicht dazu. Nach 90 Tagen löscht der Server diese Einträge. Ohne Frist bleiben nur Tagessummen, zum Beispiel die Zahl der Besuche je Herkunfts-Website. Rechtsgrundlage: Art. 6 Abs. 1 lit. f DSGVO. Mein berechtigtes Interesse ist, das Spiel zu verbessern.

Hosting: Hetzner Online GmbH, Industriestr. 25, 91710 Gunzenhausen, Deutschland. Serverstandort: Helsinki, Finnland. Mit Hetzner besteht ein Vertrag zur Auftragsverarbeitung nach Art. 28 DSGVO.

## 4. Speicher in deinem Browser

Das Spiel legt Spielstand, Profil, Einstellungen und Wiederholungen im lokalen Speicher deines Browsers ab. Dort legt es auch weitere Angaben ab, die es für den Betrieb braucht, zum Beispiel den Geräteschlüssel und, wenn du angemeldet bist, eine Kopie deiner Kontodaten. Manche Angaben hält der Browser nur, solange der Tab offen ist (Session Storage). Um eine laufende Online-Partie wieder aufnehmen zu können, speichert er außerdem ein Zertifikat (IndexedDB). Du kannst alles jederzeit in den Browser-Einstellungen löschen.

Auch ohne Konto hält der Server eine Kopie deines Profils (Name, Flagge, Inventar) und deiner Statistiken und Serien. Dein Gerät hält dafür einen zufälligen geheimen Geräteschlüssel. Der Server speichert davon nur einen Hashwert. An der Kopie hängt keine E-Mail-Adresse. Deinen echten Namen enthält sie nur, wenn du ihn als Profilnamen eingetragen hast. Sie dient dazu, deinen Spielstand wiederherzustellen und Online-Partien fair zu halten. Der Server speichert auch, wann die Kopie angelegt wurde und wann sich dein Gerät zuletzt gemeldet hat. Gehört das Gerät zu keinem Konto und meldet es sich 30 Tage lang nicht, löscht der Server die Kopie. Rechtsgrundlage: Art. 6 Abs. 1 lit. f DSGVO. Löschst du den Speicher deines Browsers, ist die Verbindung zu dieser Kopie getrennt.

Einladungslinks („Freunde einladen“): Öffnest du einen Einladungslink, fragt das Spiel mit dem Einladungscode beim Server nach dem Namen der einladenden Person (dem Namen ihres Profils auf der Bestenliste) und nach der Goldmenge der Belohnung; dabei speichert der Server den Code nicht. Dann fragt dich das Spiel, ob du die Einladung annimmst. Erst wenn du annimmst, legt es den Einladungscode mit dem Zeitpunkt im lokalen Speicher deines Browsers ab. Lehnst du ab, antwortest du nicht, bist du angemeldet, gehört dein Gerät schon zu einem Konto oder hält dein Gerät schon einen Einladungscode, speichert das Spiel nichts und verwirft den Code. Nach deinem Ja schickt dein Gerät den Code an den Server, sobald es online ist; der Server hält ihn bei der Kopie deines Geräts und nutzt ihn höchstens 30 Tage lang, und das Spiel löscht seine lokale Kopie. Eröffnest du in dieser Zeit ein Konto, verknüpft der Server dein neues Konto mit dem Konto, das dich eingeladen hat, und löscht den Code beim Gerät. Die einladende Person sieht in ihrer Einladungsliste den Namen deines Profils auf der Bestenliste (ohne Spielernummer), den Tag der Einladung, wie viele deiner Spiele für die Belohnung zählen und ob das Gold gezahlt ist. Deine E-Mail-Adresse und deine Konto-ID sieht sie nicht. Wer deinen Einladungslink öffnet, sieht in dieser Frage den Namen deines Profils auf der Bestenliste, außer dein Profil steht auf „Freunde“ oder „Privat“ oder dein Konto wird gerade gelöscht. Die Verknüpfung dient dazu, beiden Konten das Gold für die Einladung zu buchen. Löschst du dein Konto, verschwindet dein Name aus der Liste der einladenden Person; löscht sie ihr Konto, wird die Verknüpfung gelöscht.

Wenn du dich anmeldest, setzt der Server zwei Cookies. Während der Anmeldung gilt ein Anmelde-Cookie so lange wie der Anmeldelink. Danach hält dich ein Sitzungs-Cookie angemeldet, höchstens 30 Tage und 7 Tage ohne Nutzung. Die Cookies dienen nur dazu, dich anzumelden und angemeldet zu halten.

Speicher im Browser und Cookies sind für den von dir gewünschten Dienst unbedingt erforderlich (§ 25 Abs. 2 Nr. 2 TDDDG). Eine Einwilligung ist deshalb nicht nötig, und es gibt kein Cookie-Banner.

## 5. Konto und Anmeldung per E-Mail

Ein Konto ist freiwillig. Wenn du eines anlegst, speichere ich:

- deine E-Mail-Adresse,
- eine interne Konto-ID und die Rolle des Kontos,
- eine zufällig vergebene Spielernummer, die sich auch bei einem Namenswechsel nicht ändert,
- Metadaten zu Anmeldelinks und Sitzungen,
- den Zeitpunkt deiner Registrierung, den deiner letzten Nutzung und den des Besuchs davor,
- den mit dem Konto synchronisierten Spielstand und deine Sammlung,
- je Profil die Spielwährung auf dem Server: Kontostand, Buchungen, Käufe mit Spielwährung und den Stand deiner Quests und Erfolge,
- deine Partieergebnisse und deine Wertung,
- deinen Einladungscode und, wenn du über einen Einladungslink gekommen bist oder andere eingeladen hast, die Verknüpfung der Konten mit dem Zeitpunkt der Einladung und der Auszahlung (Abschnitt 4),
- deine Freundschaften und Freundschaftsanfragen mit ihren Zeitpunkten (Abschnitt 7),
- Feedback und Fehlerberichte, die du mit dem Konto sendest (Abschnitt 10).

Diese Daten werden mit dem Konto gelöscht; die Spielernummer bleibt ohne Verbindung zum Konto erhalten (Abschnitt 12).

Zur Anmeldung schicke ich dir eine E-Mail mit einem Link und einem Code. Beide gelten 15 Minuten und nur einmal. Die E-Mail-Adresse nutze ich nur für die Anmeldung und für Nachrichten, die dein Konto betreffen. Einen Newsletter gibt es nicht. Abgelaufene Links, Codes und Sitzungen löscht der Server innerhalb etwa einer Stunde. Forderst du für ein neues Konto einen Link an und nutzt ihn nicht, löscht er auf dieselbe Weise auch deine E-Mail-Adresse.

Wenn du Mitteilungen einschaltest, speichern wir zu deinem Konto die Adresse deines Geräts beim Push-Dienst, zwei Schlüssel, deine Auswahl, Sprache, Zeitzone und den Zeitpunkt der Speicherung und letzten Nutzung. Für Erinnerungen speichern wir außerdem, wann dein Gerät zuletzt eine bekommen hat und zu welcher Jahreszeit, welcher Version oder welchem Playtest. Für die Quest-Erinnerung sehen wir uns deinen Quest-Fortschritt an. Die Nachricht geht verschlüsselt über den Push-Dienst deines Browsers (Google, Mozilla, Apple oder Microsoft). Wir löschen diese Daten, wenn du dich abmeldest, dein Konto löschst, sich ein anderes Konto auf dem Gerät anmeldet oder die Adresse nicht mehr gilt.

Rechtsgrundlage: Art. 6 Abs. 1 lit. b DSGVO (Nutzungsvertrag über das Konto).

E-Mail-Versand: Die Anmeldemails versendet Resend (Plus Five Five, Inc., 2261 Market Street #5039, San Francisco, CA 94114, USA) als Auftragsverarbeiter. Dabei werden deine E-Mail-Adresse und der Inhalt der Anmeldemail in die USA übermittelt. Grundlage der Übermittlung: die Zertifizierung nach dem EU-U.S. Data Privacy Framework (Art. 45 DSGVO) und zusätzlich Standardvertragsklauseln (Art. 46 Abs. 2 lit. c DSGVO). Resend speichert die Versanddaten für die Laufzeit des Vertrags und löscht sie spätestens 90 Tage nach dessen Ende.

## 6. Online-Spiele

Für Online-Partien vermittelt mein Server die Verbindung zwischen den Spielern. Die Partie selbst läuft, wenn möglich, direkt zwischen den beiden Browsern (WebRTC). Dabei erfährt das Gerät deines Gegners technisch bedingt deine IP-Adresse. Ist eine direkte Verbindung nicht möglich, läuft der Verkehr über einen Relay-Server; dann sieht der Gegner nur dessen Adresse.

Für den Verbindungsaufbau und das Relay nutze ich Cloudflare (Cloudflare, Inc., 101 Townsend St., San Francisco, CA 94107, USA) als Auftragsverarbeiter. Das betrifft jede Online-Partie, auch wenn sie danach direkt läuft: Zu Beginn der Partie und nach einer Unterbrechung fragt dein Browser einen Server von Cloudflare, unter welcher Adresse er im Internet erreichbar ist. Cloudflare erhält dabei deine IP-Adresse, den Port und den Zeitpunkt. Während die Verbindung aufgebaut wird, kann Cloudflare in jeder Online-Partie auch die Adressen erfahren, unter denen dein Gegner erreichbar ist. Läuft die Partie über das Relay, erhält Cloudflare außerdem Dauer und Datenmenge und leitet die Spieldaten weiter. Diese sind zwischen den beiden Browsern verschlüsselt; Cloudflare kann sie nicht lesen. Deinen Namen, dein Konto und deine E-Mail-Adresse erhält Cloudflare dabei nicht.

Rechtsgrundlage: Art. 6 Abs. 1 lit. f DSGVO. Mein berechtigtes Interesse ist, dass Online-Partien auch zwischen verschiedenen Netzen zuverlässig zustande kommen. Der Vertrag zur Auftragsverarbeitung nach Art. 28 DSGVO ist Teil der Nutzungsbedingungen von Cloudflare. Cloudflare betreibt Server weltweit; Daten können in die USA übermittelt werden. Grundlage der Übermittlung: die Zertifizierung nach dem EU-U.S. Data Privacy Framework (Art. 45 DSGVO). Entfällt diese Zertifizierung, gelten Standardvertragsklauseln (Art. 46 Abs. 2 lit. c DSGVO). Eine feste Speicherfrist für diese Verbindungsdaten nennt Cloudflare nicht; Näheres steht in der [Datenschutzerklärung von Cloudflare](https://www.cloudflare.com/privacypolicy/).

Ist das Relay von Cloudflare nicht verfügbar oder dessen monatliche Datenmenge aufgebraucht, übernimmt mein eigener Server das Relay für neue Verbindungen. Beim Verbindungsaufbau erhält Cloudflare auch dann die oben genannten Daten. Stelle ich beide Aufgaben auf meinen eigenen Server um, erhält Cloudflare keine Daten.

Um zu sehen, wie oft Online-Verbindungen gelingen, speichert mein Server 30 Tage lang Tagessummen der Verbindungsergebnisse (Fehlergrund, ob die Verbindung direkt oder über ein Relay lief, und einen groben Zeitbereich). Diese Summen werden nicht zusammen mit Adresse, Konto, Gerät oder Raum gespeichert.

Zu Beginn der Partie schickt dein Spiel dem Gerät deines Gegners Name, Flagge, Level und Aussehen deines Profils. Bist du angemeldet und spielst du mit dem Profil deines Ranglisteneintrags, schickt es auch die öffentliche ID deines Profils mit (Abschnitt 7). Damit verlinkt die Wiederholung deines Gegners deinen Namen auf dein öffentliches Profil. Das gilt auch, wenn dein Profil auf „Privat“ steht: Die öffentliche ID wird trotzdem mitgeschickt.

Öffentliche Online-Partien (Quick-Match, Ranked und Wochen-Event) können andere mit einigen Sekunden Verzögerung ansehen, auch ohne Konto. Dafür senden beide Geräte Profilname, Flagge und Aussehen beider Spieler, die Einstellungen der Partie und ob du angemeldet bist an meinen Server. Eines der Geräte sendet auch den Spielstand. Sobald jemand zusieht, kommen die Steuereingaben dazu. Der Server hält diese Daten nur im Arbeitsspeicher und löscht sie wenige Minuten nach der Partie. Zuschauer sehen weder deine IP-Adresse noch dein Konto. Private Partien können nur Freunde eines der beiden Spieler ansehen, und nur, wenn der Gastgeber das nicht abgeschaltet hat. Partien eines Turniers mit Freunden können nur die Teilnehmer dieses Turniers ansehen. Bist du angemeldet und verbirgst deinen Online-Status, sind deine Partien nicht zu sehen.

Turniere mit Freunden: Wer einen Turnierraum öffnet oder betritt, sendet Profilname, Flagge und Aussehen an meinen Server. Alle im Raum sehen diese Angaben, den Turnierbaum und die Ergebnisse. Ein öffentlicher Raum steht außerdem in einer Liste, die jeder öffnen kann, mit Profilname, Flagge und Aussehen des Gastgebers, den Regeln und der Zahl der Plätze und Spieler. Einen privaten Raum sehen dort nur Freunde des Gastgebers. Der Server hält sie nur im Arbeitsspeicher und löscht sie spätestens zehn Minuten nach dem Ende des Turniers. Solange nutzt er auch die IP-Adresse, um Räume zu begrenzen und Sperren für einen Raum umzusetzen. Dein Browser merkt sich den Raum, bis du den Tab schließt. Um ein Ergebnis zu prüfen, kann der Server das Protokoll deiner Eingaben anfordern. Er speichert es danach nicht. Wenn du einen Freund einlädst, gibt mein Server deine Einladung mit den Regeln und der Zahl der Plätze und Spieler an ihn weiter und speichert sie nicht. Im Arbeitsspeicher merkt er sich nur eine Minute lang, wann du eingeladen hast, und zwei Minuten lang, wenn dein Freund ablehnt. So kann niemand mit Einladungen überhäuft werden.

Für gewertete Partien schickt dein Spiel dem Server das Protokoll deiner Eingaben. Der Server rechnet die Partie damit nach, um das Ergebnis zu prüfen und Betrug zu verhindern. Nach der Prüfung speichert er das Protokoll nicht. Er speichert das Ergebnis mit Prüfsumme und Prüfwerten, Konto und Profil deines Gegners, Zwischenstände der Partie, die Punkte im Spielverlauf, die getragene Ausrüstung, eingelöste Quests und die Zeitpunkte.

Rechtsgrundlage: Art. 6 Abs. 1 lit. b DSGVO; für die Betrugsabwehr Art. 6 Abs. 1 lit. f DSGVO.

Für Online-Partien zwischen zwei Konten zählt der Server, wie die Partien enden. Er führt Zähler je Konto und je Paar von Konten: wie oft die beiden gegeneinander gespielt haben, wie die Partien endeten (regulär oder auffällig, zum Beispiel weil ein Spieler die Partie verlassen oder kein vollständiges Eingabeprotokoll geschickt hat) und wie viele auffällige gewertete Ergebnisse gegen jeden der beiden zählen. Die Zähler dienen dazu, abgesprochene oder manipulierte Ergebnisse zu erkennen, damit die Wertungen fair bleiben (Abschnitt 17). Die Zähler eines Kontos werden mit dem Konto gelöscht, die Zähler eines Paares, sobald eines der beiden Konten gelöscht wird. Rechtsgrundlage: Art. 6 Abs. 1 lit. f DSGVO. Mein berechtigtes Interesse ist eine faire Wertung ohne Betrug.

## 7. Rangliste, Profilname und öffentliches Profil

Ab deiner ersten gewerteten Partie hat dein Konto eine Wertung nach dem Elo-System. Sie ändert sich nur durch gewertete Online-Duelle, deren Ergebnis der Server geprüft hat (Abschnitt 6). Zu jedem gewerteten Online-Duell speichert der Server deine Wertung vor und nach der Partie, oder dass sich deine Wertung nicht geändert hat. Damit zeigt dir der Endbildschirm die Änderung. Diese Einträge liest nur dein Konto; sie werden mit dem Konto gelöscht.

Gewertete Duelle gibt es in den Modi Classic und Turbo. Zu jedem gewerteten Duell speichert der Server auch den Modus. In jedem Modus, in dem du gewertet gespielt hast, hat dein Konto eine eigene Wertung und einen eigenen Rang. Was dieser Abschnitt über Wertung und Rangliste sagt, gilt für jeden Modus getrennt. Deine Einstellung „Öffentlich“, „Freunde“ oder „Privat“ gilt für beide.

Bist du angemeldet, speichert der Server einen Eintrag für die Rangliste: Name und Flagge des Profils, das du in den Profileinstellungen dafür wählst, sonst deines aktiven Profils. Stehst du unter den ersten 100, sieht jeder, der die Rangliste aufruft, auch ohne Konto, deinen Rang, diesen Namen, diese Flagge, deine Wertung, die Zahl deiner gewerteten Partien und ob deine Wertung noch vorläufig ist. Stehst du auf einer der Ranglisten (gesamt, Kontinent oder Land) unter den ersten drei, zeigt sie dort auch das Aussehen deines Profils (Kopfform, Teile und Farbe), so wie dein öffentliches Profil. Deinen eigenen Eintrag mit Rang siehst du dort immer, auch außerhalb der ersten 100. Deine E-Mail-Adresse und deine Konto-ID zeigt die Rangliste nicht. Wähle einen Namen, der dich nicht identifiziert, wenn du nicht erkannt werden willst.

Zu deinem Eintrag gehört ein öffentliches Profil. Es hat eine eigene Adresse mit einer zufälligen öffentlichen ID (wobble-beach.gg/#/p/…). Die ID wird nicht aus deinem Konto oder deinem Profil abgeleitet. Jeder, der die Adresse kennt, kann das Profil ansehen, auch ohne Konto. Die Rangliste und Wiederholungen (Abschnitt 8) verlinken deinen Namen dorthin. Das öffentliche Profil zeigt den Namen und die Flagge deines Eintrags, dein Level, deine Wertung und ob sie noch vorläufig ist, deinen Rang in der Rangliste und das Aussehen deines Profils (Kopfform, Teile, Farbe und Ball; nur, was dein Profil besitzt). Dazu zeigt es Zahlen, die der Server selbst führt: Partien, Siegquote, beste Siegesserie, Online-Siege, Schmetterbälle und Spielzeit. Sie setzen sich aus dem Stand zusammen, den der Server bei der Umstellung deines Kontos festgehalten hat, und aus den Partien, die er seitdem geprüft hat. Statistiken, die dein Spiel selbst zählt, zeigt das öffentliche Profil nicht. Deine E-Mail-Adresse, deine Konto-ID und deine Profil-ID zeigt es auch nicht.

In den Profileinstellungen und in der Rangliste stellst du dein Profil auf „Öffentlich“, „Freunde“ oder „Privat“. Ist es privat, erscheint dein Eintrag nicht in der Rangliste, und die Adresse deines öffentlichen Profils antwortet wie eine unbekannte Adresse: Besucher sehen „nicht gefunden“. Angemeldete Spieler können dich dann nur noch über die Spielersuche finden, wenn sie deinen ganzen Namen zusammen mit deiner Spielernummer eingeben (Name#1234). Steht es auf „Freunde“, erscheint dein Eintrag ebenfalls nicht in der Rangliste. Dein öffentliches Profil sehen dann nur du und deine Freunde, wenn sie angemeldet sind. Alle anderen sehen unter der Adresse nur den Namen deines Eintrags, dass das Profil nur für Freunde sichtbar ist und, wenn sie angemeldet sind, ob sie dir eine Freundschaftsanfrage schicken können. Deine Wertung zählt weiter; du siehst sie und die Zahl deiner Partien, aber keinen Rang. Hattest du dich vor dieser Änderung in der Rangliste verborgen, ist dein Profil privat, sonst öffentlich. Eine Änderung zeigt die Adresse spätestens nach 30 Sekunden. Wertung, Eintrag und öffentliches Profil werden mit dem Konto gelöscht.

Nur bestätigte Administratoren können die Kontoliste lesen. Neben der internen Konto-ID, der letzten Nutzung und der Zahl verknüpfter Geräte zeigt sie den für deinen Ranglisteneintrag veröffentlichten Namen, seine zufällige öffentliche ID und ob er verborgen ist. Ein sichtbarer Name verlinkt auf das öffentliche Profil. Ein verborgener Name hat eine Kennzeichnung und keinen Link; auch Administratoren können über diese Liste kein privates Profil öffnen. Namen aus Profilen, die nie für die Rangliste veröffentlicht wurden, sind nicht enthalten. Die Liste liefert keine E-Mail-Adressen, Geräte-IDs oder Spielstände. Konten mit vorgemerkter Löschung sind ausgeschlossen.

Die Rangliste führt nur Konten, deren letztes gewertetes Online-Duell höchstens 30 Tage zurückliegt; das gilt auch für ein Duell, das die Wertung nicht geändert hat. Liegt es länger zurück, erscheint dein Eintrag nicht und zählt nicht für die Ränge anderer. Deine Wertung bleibt erhalten, und nach dem nächsten gewerteten Duell stehst du wieder in der Rangliste. Dafür nutzt der Server die Zeitpunkte deiner gewerteten Duelle.

Neben der weltweiten Rangliste gibt es Ranglisten für Kontinente und Länder. Der Server ordnet dich über die Flagge deines Eintrags einem Land und einem Kontinent zu; ohne Flagge gehörst du zu keiner Region. Eine Länder- oder Kontinentrangliste gibt es nur, solange dort mehr als 25 Konten nach den Regeln oben in der Rangliste stehen. Bist du angemeldet, siehst du nur die Ranglisten deiner eigenen Region. Rufst du die Rangliste ohne Konto auf, schickt das Spiel die Flagge deines Profils im Browser mit, und du siehst die Ranglisten dieses Landes und seines Kontinents; der Server speichert diese Flagge nicht. Wer eine Länder- oder Kontinentrangliste sieht, sieht dort deinen Rang in der Region und dieselben Angaben wie in der weltweiten Rangliste. Private und inaktive Konten erscheinen auch dort nicht. Vor deinem ersten gewerteten Duell kannst du die Flagge deines Eintrags jederzeit ändern, danach nur einmal in 30 Tagen. Dafür speichert der Server den Zeitpunkt deiner letzten Änderung.

Freunde: Bist du angemeldet und hat dein Eintrag einen Namen, kannst du anderen Spielern eine Freundschaftsanfrage schicken. Das Spiel nennt dem Server dafür die öffentliche ID ihres Profils. Der Server speichert jede Anfrage mit Absender, Empfänger und Zeitpunkt. Nimmt der Empfänger an, speichert der Server die Freundschaft der beiden Konten mit dem Zeitpunkt und löscht die Anfrage. Ziehst du eine Anfrage zurück, wird sie gelöscht. Lehnt der Empfänger ab, speichert der Server die Ablehnung mit ihrem Zeitpunkt; 30 Tage lang kann der Absender ihm dann keine neue Anfrage schicken. Innerhalb etwa einer Stunde nach Ablauf dieser 30 Tage löscht der Server die Ablehnung; früher, wenn die beiden Freunde werden oder eines der beiden Konten gelöscht wird. Jeder der beiden kann eine Freundschaft jederzeit beenden; dann löscht der Server sie.

Spielersuche: Angemeldete Spieler können andere über den Namen oder die Spielernummer suchen, um ihnen eine Freundschaftsanfrage zu schicken. Gefunden wirst du nur, wenn dein Eintrag einen Namen hat und „Freundschaftsanfragen erlauben“ eingeschaltet ist. Über den Namen findet man nur öffentliche Profile, über die Spielernummer auch Profile, die auf „Freunde“ stehen. Ein privates Profil findet nur, wer den ganzen Namen und die Spielernummer zusammen eingibt. Deine Freunde und Spieler, mit denen eine Anfrage offen ist, finden dich immer. Die Suche zeigt die öffentliche ID, Name und Flagge deines Eintrags, dein Level, das Aussehen deines Profils und ob ihr befreundet seid oder eine Anfrage offen ist. Deine Spielernummer zeigt sie nicht. Das Spiel schickt den eingegebenen Text an den Server; der Server speichert ihn nicht und schreibt ihn in kein Protokoll.

In deiner Freundesliste und bei Anfragen siehst du von der anderen Person die öffentliche ID, Name und Flagge ihres Eintrags, ihr Level und das Aussehen ihres Profils. Sie sieht dieselben Angaben von dir. Das gilt auch, wenn ein Profil auf „Freunde“ oder „Privat“ steht. Deine E-Mail-Adresse und deine Konto-ID sieht sie nicht.

In den Profileinstellungen schaltest du „Freundschaftsanfragen erlauben“ ein oder aus; am Anfang ist der Schalter an. Ist er aus, kann dir niemand eine Anfrage schicken, und der Absender bekommt dieselbe Antwort wie für eine unbekannte ID. Bestehende Freundschaften bleiben, und Anfragen, die schon offen sind, kannst du weiter annehmen. Den Schalter und die Sichtbarkeit deines Profils speichert der Server bei deinem Eintrag. Freundschaften und Anfragen werden mit dem Konto gelöscht (Abschnitt 12).

Online-Status: Bist du angemeldet, hat dein Eintrag einen Namen und ist das Spiel offen und sichtbar, hält das Spiel eine Verbindung zum Server. Darüber sehen deine Freunde, ob du online bist und ob du gerade eine Partie spielst, auch bei Partien auf deinem Gerät, etwa gegen Bots, in der Karriere oder im Turnier. Den Modus, den Gegner und den Spielstand sehen sie nicht. Niemand sonst sieht deinen Status: weder Spieler, deren Anfrage offen ist oder abgelehnt wurde, noch eine öffentliche Adresse. Über dieselbe Verbindung erfährt das Spiel, wenn sich deine Freunde oder Anfragen ändern. Für die Verbindung holt das Spiel zuerst einen einmal gültigen Schlüssel, den der Server höchstens 60 Sekunden im Arbeitsspeicher hält. Deinen Status hält der Server nur im Arbeitsspeicher, solange du verbunden bist, und noch 15 Sekunden nach dem Ende deiner letzten Verbindung, damit dich ein Neuladen nicht als offline zeigt. Einen Verlauf deiner Online-Zeiten speichert er nicht.

In den Profileinstellungen schaltest du „Meinen Status Freunden zeigen“ ein oder aus; am Anfang ist der Schalter an. Ist er aus, sehen dich alle deine Freunde als offline. Den Schalter speichert der Server bei deinem Eintrag; er wird mit dem Konto gelöscht (Abschnitt 12).

Rechtsgrundlage: Art. 6 Abs. 1 lit. b DSGVO.

## 8. Geteilte Wiederholungen

Wenn du eine Wiederholung teilst, lädst du sie auf meinen Server. Jeder mit dem Link kann sie ansehen. Der Link hängt an keinem Konto. Sie enthält die Profilnamen und das Aussehen der beteiligten Spieler. Der Server speichert sie 30 Tage, danach wird sie gelöscht.

Neu aufgenommene Wiederholungen enthalten außerdem die öffentliche ID jedes Spielers, der angemeldet mit dem Profil seines Ranglisteneintrags spielt (Abschnitt 7). Sein Name verlinkt dann auf sein öffentliches Profil. Ist das Profil privat oder das Konto gelöscht, zeigt der Link „nicht gefunden“. Das gilt auch für private Profile: Die Wiederholung speichert die öffentliche ID, ihr Link zeigt aber „nicht gefunden“. Stellst du dein Profil später auf „Öffentlich“, führen auch ältere Wiederholungen zu deinem Profil. Aus Wiederholungen anderer Spieler lässt sich die ID nicht nachträglich entfernen. Eine Wiederholung enthält keine E-Mail-Adresse, keine Konto-ID und keine Profil-ID.

Bist du angemeldet, speichert der Server außerdem bis zu 20 Wiederholungen in deinem Konto. Sie werden mit dem Konto gelöscht.

## 9. Playtest: deine Meinung zu neuen Spielzügen

Im Playtest kannst du neue Spielzüge ausprobieren und bewerten. Das ist freiwillig. Wenn du auf „Senden“ tippst, speichert mein Server:

- deinen Daumen (hoch oder runter) je Spielzug,
- deinen Kommentar, wenn du einen schreibst (höchstens 300 Zeichen),
- die Geräteart (Tastatur oder Maus, Touch oder Gamepad),
- ob du gegen den Bot oder online gespielt hast,
- welche Einstellung der Spielzüge du bewertet hast (eine Nummer; die Einstellungen sind für alle Spieler gleich),
- eine zufällige Nummer und den Zeitpunkt der letzten Änderung.

Die Nummer erzeugt das Spiel in deinem Browser-Speicher (Local Storage), nur für diese Bewertung. Damit zählt jedes Gerät einmal je Einstellung, und du kannst deine Stimme ändern. Name, Konto und IP-Adresse speichere ich nicht dazu. Die IP-Adresse nutzt der Server nur im Arbeitsspeicher, um Anfragen zu begrenzen. Bitte schreibe keine persönlichen Angaben in den Kommentar.

Der Server löscht jede Bewertung 90 Tage nach ihrer letzten Änderung. Du kannst sie vorher selbst löschen: Nimm alle Daumen zurück, leere den Kommentar und tippe auf „Senden“. Das löscht deine Bewertungen zu allen Einstellungen. Wenn du deinen Browser-Speicher leerst, kann ich die Bewertungen deinem Gerät nicht mehr zuordnen.

Rechtsgrundlage: Art. 6 Abs. 1 lit. f DSGVO. Mein berechtigtes Interesse ist, neue Spielzüge anhand der Meinung der Spieler zu verbessern.

## 10. Feedback und Fehlerberichte

Du kannst das Spiel bewerten, Feedback schreiben oder einen Fehler melden, auch ohne Konto. Das ist freiwillig. Beim Öffnen fragt das Formular den Server nur, ob er gerade Nachrichten annimmt. Deine Eingaben sendet das Spiel erst, wenn du auf „Senden“ tippst.

Bei einer Bewertung oder Feedback speichert mein Server:

- deine Bewertung von 1 bis 5, wenn du eine gibst,
- deinen Text, wenn du einen schreibst (höchstens 1.000 Zeichen),
- den Zeitpunkt, bei einer anonymen Nachricht auf die volle Stunde abgerundet,
- dein Konto, aber nur, wenn du angemeldet bist und statt „Anonym“ deinen Namen wählst.

Vorausgewählt ist „Anonym“. Dann sendet das Spiel weder deine Anmeldung noch deinen Geräteschlüssel mit, und ich speichere weder Konto noch Gerät, Name, IP-Adresse oder Partienummer dazu.

Bei einem Fehlerbericht gibt es keine anonyme Auswahl. Bist du angemeldet, speichert der Server ihn mit deinem Konto. Spielst du ohne Konto, speichert er ihn ohne Konto. Die technischen Daten und die Wiederholung mit den Spielernamen gehören in beiden Fällen dazu. Zu einem Fehlerbericht gehören:

- dein Text (höchstens 1.000 Zeichen) und der Zeitpunkt, ohne Konto auf die volle Stunde abgerundet,
- technische Daten: Spielversion, Browser und Betriebssystem, Geräteart, Bildschirmgröße, Sprache und der Bildschirm im Spiel, von dem du kommst,
- eine unveränderte Kopie der Wiederholung deiner letzten beendeten Partie, wenn auf deinem Gerät eine gespeichert ist. Sie enthält die Namen und das Aussehen aller Spieler dieser Partie, die Eingaben und, bei angemeldeten Spielern, die öffentliche ID (Abschnitt 8).

Das Formular zeigt dir die technischen Daten und die Partie, bevor du sendest. Bitte schreibe keine persönlichen Angaben in den Text.

Nur bestätigte Administratoren lesen die Nachrichten und spielen die Wiederholungen ab. Bei einer Nachricht mit Konto sehen sie die interne Konto-ID und den Namen deines Ranglisteneintrags. Die IP-Adresse nutzt der Server nur im Arbeitsspeicher, um Anfragen zu begrenzen. Das Anfrageprotokoll enthält auch bei diesen Nachrichten Routenmuster, Statuscode und Dauer (Abschnitt 3), aber nie deinen Text und keine Adressen.

Der Server löscht Nachrichten und Wiederholungen nach 180 Tagen. Wird der Platz knapp, löscht er die ältesten Wiederholungen früher. Nachrichten mit Konto werden mit dem Konto gelöscht, samt Wiederholung. Anonyme Bewertungen und anonymes Feedback kann ich niemandem zuordnen und deshalb auch nicht auf Anfrage heraussuchen.

Bei einem Fehlerbericht ohne Konto ist das anders: Die Wiederholung zeigt, welcher Spieler du warst, mit Namen. Warst du bei dieser Partie angemeldet, enthält sie auch deine öffentliche ID. Daran kann man dich erkennen, auch wenn du beim Senden nicht mehr angemeldet bist. Ein solcher Bericht hängt nicht an deinem Konto. Er bleibt deshalb auch nach der Löschung deines Kontos gespeichert, höchstens 180 Tage. Möchtest du ihn früher löschen lassen, schreib mir und nenne den Namen und ungefähr die Zeit der Partie.

Hat ein anderer Spieler eure gemeinsame Partie gemeldet, bleibt dein Name in dieser Wiederholung, bis sein Bericht gelöscht wird, spätestens nach 180 Tagen.

Rechtsgrundlage: Art. 6 Abs. 1 lit. f DSGVO. Mein berechtigtes Interesse ist, das Spiel zu verbessern und Fehler zu finden und zu beheben.

## 11. Speicherdauer

- Kontodaten: bis du das Konto löschst.
- Daten für Mitteilungen: bis du dich abmeldest, dein Konto löschst, sich ein anderes Konto auf dem Gerät anmeldet oder die Adresse nicht mehr gilt.
- Kopie deines Profils ohne Konto: bis sich dein Gerät 30 Tage lang nicht gemeldet hat.
- Anmeldelinks und Codes (15 Minuten gültig) und Sitzungen (höchstens 30 Tage, 7 Tage ohne Nutzung): Der Server löscht sie innerhalb etwa einer Stunde nach Ablauf.
- Besuchszählung: 90 Tage; Tagessummen ohne Frist.
- Tagessummen der Verbindungsergebnisse: 30 Tage.
- Geteilte Wiederholungen: 30 Tage.
- Abgelehnte Freundschaftsanfragen: 30 Tage.
- Bewertungen aus dem Playtest: 90 Tage nach der letzten Änderung.
- Feedback und Fehlerberichte mit ihren Wiederholungen: 180 Tage, mit Konto gesendete längstens bis zur Löschung des Kontos.
- Löschprotokoll, Hashwerte gesperrter Geräteschlüssel und Spielernummern gelöschter Konten: ohne Frist (Abschnitt 12).
- Server-Logs: Es gibt kein Zugriffsprotokoll. Die Protokolle (Abschnitt 3) sind in der Größe begrenzt und werden laufend überschrieben; eine feste Frist haben sie nicht.
- Sicherungen: Jeden Tag sichert der Server die Datenbank und das Löschprotokoll. Die Sicherungen liegen auf dem Server und verschlüsselt an einem zweiten Speicherort und werden nach 14 Tagen gelöscht. Vor einem Update sichert er die Datenbank zusätzlich; auch diese Sicherungen werden nach 14 Tagen gelöscht. Der Hoster bewahrt tägliche Sicherungen des Servers 7 Tage auf. Das Löschprotokoll (Abschnitt 12) sorgt dafür, dass eine eingespielte Sicherung ein gelöschtes Konto nicht zurückbringt.

## 12. Konto löschen

Du kannst dein Konto im Spiel selbst löschen. Dafür bestätigst du die Löschung über einen frischen Anmeldelink. Gelöscht werden das Konto, alle Sitzungen, offene Anmeldelinks und die verknüpften Spieldaten. Die Wiederholungen in deinem Konto und die mit dem Konto gesendeten Nachrichten (Abschnitt 10) werden mit gelöscht. Ein geteilter Link hängt an keinem Konto. Er bleibt bis zum Ende seiner 30 Tage abrufbar, auch nach der Kontolöschung. Auf Anfrage entferne ich ihn früher. Ich führe ein Löschprotokoll, damit eine eingespielte Sicherung gelöschte Konten nicht wiederherstellt. Es enthält die interne Konto-ID und Hashwerte der Geräteschlüssel, keine E-Mail-Adresse und keine Spieldaten. Außerdem behält die Datenbank ohne Frist die Hashwerte gesperrter Geräteschlüssel, damit ein gelöschtes Gerät nicht zurückkommt. Auch darin stehen keine E-Mail-Adresse und keine Spieldaten.

Mit dem Konto werden auch dein Ranglisteneintrag und dein öffentliches Profil gelöscht, mit seiner öffentlichen ID und dem veröffentlichten Aussehen. Ebenso werden deine Freundschaften und alle Freundschaftsanfragen von dir und an dich gelöscht; du verschwindest aus den Freundeslisten der anderen. Die Adresse des Profils zeigt danach, spätestens nach 30 Sekunden, „nicht gefunden“. Wiederholungen anderer Spieler und geteilte Wiederholungen können die öffentliche ID weiter enthalten; ihr Link zeigt dann ebenfalls „nicht gefunden“.

Nach der Löschung bleibt die bloße Spielernummer ohne Verknüpfung zu einem Konto oder anderen Daten ohne Frist in der Datenbank, damit sie nicht erneut vergeben wird.

## 13. Empfänger

Deine Daten erhalten nur die genannten Auftragsverarbeiter (Hosting, E-Mail-Versand, Verbindung bei Online-Partien), wenn du Mitteilungen einschaltest, der Push-Dienst deines Browsers (Google, Mozilla, Apple oder Microsoft) und, wie in Abschnitt 6 bis 8 beschrieben, andere Spieler und Besucher öffentlicher Profile. Ich verkaufe keine Daten und gebe sie nicht zu Werbezwecken weiter.

## 14. Deine Rechte

Du hast das Recht auf Auskunft (Art. 15 DSGVO), Berichtigung (Art. 16), Löschung (Art. 17), Einschränkung der Verarbeitung (Art. 18) und Datenübertragbarkeit (Art. 20).

**Widerspruch (Art. 21 DSGVO):** Soweit ich Daten auf Grundlage von Art. 6 Abs. 1 lit. f DSGVO verarbeite, kannst du aus Gründen, die sich aus deiner besonderen Situation ergeben, jederzeit widersprechen.

Schreib dafür an [admin@volkerotto.net](mailto:admin@volkerotto.net).

Du kannst dich außerdem bei einer Aufsichtsbehörde beschweren (Art. 77 DSGVO). Für mich zuständig ist das Unabhängige Landeszentrum für Datenschutz Schleswig-Holstein (ULD), Holstenstraße 98, 24103 Kiel.

## 15. Pflicht zur Angabe

Du musst keine Daten angeben, um zu spielen. Für ein Konto ist eine E-Mail-Adresse nötig; ohne sie kann ich kein Konto anlegen.

## 16. Kinder

Wobble Beach richtet sich nicht an Kinder unter 16 Jahren. Bist du jünger, frag deine Eltern, bevor du ein Konto anlegst. Ohne Konto kannst du immer spielen.

## 17. Automatisierte Entscheidungen

Eine feste Regel entscheidet ohne menschliche Prüfung im Einzelfall, ob ein gewertetes Ergebnis deine Wertung ändert. Grundlage sind die Zähler aus Abschnitt 6. Zählen gegen ein Konto in den gewerteten Partien gegen denselben Gegner viele auffällige Ergebnisse, und machen sie einen großen Teil dieser Partien aus, gilt das Konto für dieses Paar als auffällig. Gewinnt es eine gewertete Partie gegen diesen Gegner, ändert sich die Wertung keines der beiden Spieler. Die Regel sperrt kein Konto und schränkt sonst nichts ein. Hältst du eine solche Entscheidung für falsch, schreib an [admin@volkerotto.net](mailto:admin@volkerotto.net). Eine Entscheidung mit rechtlicher oder ähnlich erheblicher Wirkung im Sinne von Art. 22 DSGVO ist das nicht.

## 18. Änderungen

Ich passe diese Erklärung an, wenn sich das Spiel oder die Rechtslage ändert. Es gilt die Fassung auf dieser Seite. Stand: 31. Dezember 2026.
`;
