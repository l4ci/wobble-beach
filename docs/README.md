# Dokumentation

[Projektstart und Befehle](../README.md)

## Themen

- [Menüs und Navigation](menus.md)
- [Sprach-URLs, Screen-Routen und geteilte Links](navigation.md)
- [Lokale Replays](replays.md)
- [Steuerung und Neigung](controls.md)
- [Match und Regeln](match.md)
- [Online-Spielfluss und Pausen](online.md)
- [Kosmetik und Stranddekoration](cosmetics.md)
- [Optionale Spielerkonten](accounts.md)
- [Tägliche und wöchentliche Quests](quests.md)
- [Deploy](deploy.md)
- [Release-Checkliste inkl. News-Entwurf](release.md)
- [Kontobetrieb, Mailversand und Wiederherstellung](account-operations.md)
- [Admin-Kennzahlen](admin.md)
- [Härtungshinweise aus dem Security-Audit: Triage](security-hardening-triage.md)
- [Entwicklung und Ordnerstruktur](development.md)

## Referenzen

- Design-Spec: [docs/superpowers/specs/2026-11-01-modular-refactor-design.md](superpowers/specs/2026-11-01-modular-refactor-design.md)
- Plan: [docs/superpowers/plans/2026-11-01-modular-refactor.md](superpowers/plans/2026-11-01-modular-refactor.md)
- Spielmechanik (generiert, `pnpm gen:docs`): [docs/mechanics/](mechanics/)
- Architektur und Eigenheiten: [KNOWLEDGE.md](../KNOWLEDGE.md)
- Offene Punkte: [GitHub-Issues](https://github.com/l4ci/wobble-beach/issues)

## Neue Verhaltensnotizen beitragen

Neue oder geänderte Verhaltensnotizen ergänzen die passende Themenseite oben, nicht die Projekt-README. Zusammengehörige Regeln stehen gemeinsam im jeweiligen Abschnitt; nicht nach Issue oder PR gruppieren. Hinweise zur Ablage von Code gehören nach [Entwicklung](development.md), Betriebsanleitungen nach [Deploy](deploy.md) oder [Kontobetrieb](account-operations.md).

Falls ein neues Thema eine eigene Seite benötigt, diese hier und im Inhaltsverzeichnis der [Projekt-README](../README.md) verlinken. Relative Links vom neuen Dateipfad aus prüfen.

`docs/mechanics/` bleibt ausschließlich generiert: Werte und Regeln in den Quellen ändern und mit `pnpm gen:docs` erzeugen. Handgeschriebene Erläuterungen stehen in den Themenseiten neben diesem Index; der Generator verwaltet alle Markdown-Dateien in `docs/mechanics/`.
