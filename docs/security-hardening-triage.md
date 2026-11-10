# Härtungshinweise aus Security-Audit run-1: Triage

Quelle: Abschnitt 6 des Audit-Berichts (Stand `597ac06c`, Issue #713). Keine der Notizen ist allein eine Schwachstelle. Je Notiz gilt eine Entscheidung:

- **Fix**: eigenes Issue, klein, lohnt sich.
- **Eigen**: wird von einem bestehenden Issue abgedeckt (Nummer genannt).
- **Drop**: bewusst nicht umsetzen, mit Grund.

Stand im Code geprüft am HEAD von `w1/713`: `esc()` kodiert `'` weiterhin nicht, `errorHandler` reicht unbekannte Fehler weiter (`errors.ts:45`), `wbsignal` gilt auch im Release (`debug-session.ts:42-44`), `MAX_TICKS` ist 1 000 000, `trustProxy` ist ein Boolean, `deploy/` enthält weder CSP noch `X-Frame-Options`.

## Zu beheben (neue Issues vorgeschlagen)

| # | Notiz | Entscheidung | Grund |
|---|-------|--------------|-------|
| 1 | Kein `frame-ancestors` / `X-Frame-Options` im Edge-Caddy und in `deploy/Caddyfile` | Fix: beide Header in den Header-Block | Eine Zeile, kein Risiko, schließt UI-Redress |
| 2 | Keine CSP | Fix, eigenes Issue | Größer: Inline-Skripte und -Styles in `index.html` müssen zuerst geprüft werden. Zuerst `Content-Security-Policy-Report-Only` |
| 3 | `wbdebug=1&wbsignal=<url>` im Release | Fix: `signalUrl` und `stunOnlyIce` nur bei `import.meta.env.DEV` oder `ws://localhost`/`127.0.0.1` | Widerspricht dem eigenen Kommentar im Code |
| 4 | `esc()` kodiert `'` nicht | Fix: an `markdown.ts escapeHtml` angleichen | Zwei Zeilen, latent |
| 5 | `errorHandler` sendet rohen Fehler (Postgres-Code und Meldung in 500) | Fix: unbekannte Fehler auf `{error:'internal'}` mit Status 500, Detail ins Log | Kein Datenabfluss über Tenants, aber unnötig offen |
| 6 | `GET /replays/:shareId` und Konto-Replay-`:id` reichen beliebige Strings (auch NUL) an Postgres | Fix: Nicht-UUID vor der Abfrage ablehnen | Beseitigt den `22021`-Pfad aus Notiz 5 an der Quelle. Zusammen mit 5 |
| 7 | `routePath`: `encodeURIComponent` lässt `.` und `..` durch | Fix: Punkt-Segmente ablehnen (`packages/shared/src/protocol/routes.ts`) | Klein. Server vergibt UUIDs, daher nur Defense in Depth |
| 8 | `MAX_TICKS` 1 000 000 bei ca. 36 000 pro Match | Fix: Obergrenze auf das echte Maximum senken | Ein 512-KiB-Replay lässt den Viewer 1 Mio. Ticks simulieren (Client-DoS bei geteiltem Link) |
| 9 | Schnell-Match und Rematch: Gast prüft Regeln nicht (`QUICK_RULES`, vorherige Regeln) | Fix: bei Abweichung `reject 'invalid'` | Fremde landen sonst in Turbo/Best-of-5. Regeln sind symmetrisch, daher Produkt-Härtung statt Lücke |
| 10 | Cookie ohne `__Host-`, `cookieSecret` nimmt den ersten `wobble_session`-Wert | Fix, klein: letzten oder genau einen Wert akzeptieren, bei mehreren ablehnen | `__Host-` selbst geht nicht, solange `Path=/api` gilt. Rename erst, wenn der Pfad auf `/` wechselt |
| 11 | Login-Mail-Budget nur Ein-Minuten-Fenster (ca. 4320 Mails/Tag je Adresse), kein globales Mail-Limit | Fix: Stunden-/Tages-Cap je Adresse und global | Schützt Resend-Reputation und Kontingent |
| 12 | `/preview` ohne eigenes Limit, zweites Orakel für Raumcodes | Fix: eigenes `rateLimit` (z. B. 10/min/IP, nur IP-Schlüssel) | Zusammen mit 13 |
| 13 | `/signal`-Join-Budget gilt je Verbindung (ca. 200 Versuche/min/IP) | Fix: Joins auch dem IP-Schlüssel anlasten. Eventuell Code auf 5 Zeichen | 4 Zeichen über 32 Buchstaben, ca. 1,05 Mio. Codes |
| 14 | `TURN_SECRET` auf der coturn-Kommandozeile | Fix: Konfigurationsdatei oder Secret-Mount | Sichtbar in der Prozessliste des Hosts |
| 15 | Images nicht per Digest gepinnt, `pnpm` ohne Hash | Fix: Digests pinnen, Renovate oder manuelle Pflege klären | Reproduzierbarkeit der Lieferkette |
| 16 | `.dockerignore` listet nur `deploy/.env` | Fix: `**/.env*` | Eine Zeile |
| 17 | `compose`: kein `cap_drop: ALL`, `read_only`, `no-new-privileges` | Fix | Standard-Härtung, mit Test auf Schreibpfade (Upload-Volumes, tmp) |
| 18 | `AuthBudgets.take` scannt die ganze Map je Aufruf | Fix: Ablauf-Queue | Hängt an #703 (Tabelle füllen). Dort mitnehmen |

## Von bestehenden Issues abgedeckt

| Notiz | Issue |
|-------|-------|
| `normStats` normalisiert nicht alle Zähler, `stats.ts` setzt sie roh in `innerHTML`; Profil-ID-Zeichensatz (`doc-keys.ts`); fehlende CSP als Verstärker | #709 (CSP bleibt als Punkt 2 oben) |
| IPv6 `/64`; `trustProxy: true` nimmt den linken `X-Forwarded-For`-Wert | #700 |
| Web-Caddy überschreibt `X-Forwarded-For` auf dem Crawler-Pfad, alle Vorschauen teilen einen Bucket | #700 |
| 426-Check und `/connect-failures`-CORS vergleichen den rohen Pfad | #705 |
| Reconnect: Fremder übernimmt den freien Sitz; Host verlässt Code-Raum, Dritter wird Host | #710 |
| Zero-Cost-Pause: Gast setzt `point=true` per `pause-intent`/`pause-sync`/`pause-state-ack` | #706 |
| coturn: 41 Relay-Ports, Quota 80, anonyme Zugangsdaten; Deny-Liste ohne `192.0.0.0/24`, `198.18.0.0/15`, `240.0.0.0/4` | #708 (Deny-Liste dort ergänzen) |
| Lockstep-Frames ohne Match-ID; Seed als einzige Match-ID | #712 |
| Visual-Test-Server: `listen` ohne Host, Dotfiles erreichbar | #701 |
| `room_metric_events`, Kontingente, Idle-Sockets | #707, #711 |

## Verworfen

| Notiz | Grund |
|-------|-------|
| Neuer Login-Link widerruft ältere nicht; Logout beendet nur die aktuelle Sitzung | Alle Links gehen an dasselbe Postfach und laufen in `AUTH_LOGIN_TTL_MS` ab. Kein zugesichertes Verhalten. Erst relevant, wenn „überall abmelden“ gewünscht wird (Produktfrage, kein Security-Item) |
| Geteilte Replays ohne Besitzerfeld, Konto-Löschung kann sie nicht widerrufen | In `docs/accounts.md` als gewollt dokumentiert (30-Tage-TTL). Ändert sich nur mit dem Vertrag |
| Raumlink tritt beim ersten Laden ohne Bestätigung bei | In `docs/navigation.md` als gewollt dokumentiert. Produktentscheidung |
| Kein `iceTransportPolicy: 'relay'` | Direktpfad ist dokumentierte Absicht. Eine Opt-in-Einstellung kostet TURN-Last. Nur bei Nutzerwunsch |
| `/preview` offenbart Host-Namen | Code ist Bearer-Fähigkeit, ein richtiger Code gibt den Namen ohnehin preis. Nur das Limit zählt (Punkt 12) |
| Karte nur für den exakten Crawler-Pfad ausliefern | User-Agent ist fälschbar. Praktisch nicht umsetzbar |
| Hostname im Vorschau-Text (≤ 18 Zeichen) | Escaped, kein Markup. Inhaltsspoofing in dieser Länge hinnehmbar |
| `signal`-Payloads behalten Zusatzschlüssel | Empfänger-Parser ignoriert sie bereits. Kein Ausnutzungspfad |
| `rooms.card()` ruft `sweep()` je Anfrage | Durch Ratenlimit und Raumzahl begrenzt, vernachlässigbar |
| `deviceBySecretHash`-Lookup auch für 429-Anfragen | Kosten gering und durch Limit begrenzt. Nach #700 neu bewerten |
| Löschjournal liest und parst alles je Löschung; `reconcile` purgt alle alten Intents | Linear in Lebenszeit-Löschungen, heute klein. Bei Wachstum neu bewerten |
| Journal-Integrität hängt am Betreiber | Operativ dokumentiert, in `CLAUDE.md` als Regel verankert |
| Pg-/Memory-Logout erreichen denselben Zustand unterschiedlich | Kein Fehler. Ein Integrationstest für die Kaskade (Migration 004) wäre nett, kein Security-Item. Siehe unten |
| `normalizedEmail` erlaubt `%` und `!` | Mail geht nur an den MTA der Domain, keine Injektion. Hängt an dessen Relay-Policy. Niedrig |
| Lenientes `normalizeCollection` beim Restore | Gespeicherte Zeilen stammen nur aus validierten Schreibvorgängen |
| `/signal` akzeptiert jeden Origin | Kein Ambient-Credential, kein Cross-Site-Hijack. Ein Origin-Allowlist-Check wäre eigener Aufwand mit Dev-Ausnahmen, Nutzen klein |
| Room-Codes: Host-Name nach Beitritt sichtbar | Siehe Punkt 13 |
| `ReplayService.share` hartkodiert `https://wobble-beach.gg` | Einzel-Deployment. Kein Security-Thema |
| Entführung von Geräten bei Konto-Löschung (`memory-store.ts` 54-56) | Folge von #702, mit dessen Fix erledigt |
| Self-Farming eigener AFK-/Forfeit-Siege | Gleicher Prinzipal, gewollt. `claimSettlement`/`afkReceipts` verhindern Doppelgutschrift |
| Legacy-`pause`/`resume`-Varianten im Guard | Klein. Bei nächster Berührung von `protocol.ts` entfernen, kein eigenes Issue |
| Visual-Test-Server: Dual-Stack | Gehört zu #701 |

## Offene Frage

Notiz „Pg-/Memory-Logout“: ein Integrationstest, der die Kaskade aus Migration 004 absichert, ist billig. Er hat kein Security-Gewicht und bekommt kein eigenes Issue, bis jemand die Migration anfasst.
