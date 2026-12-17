# Decisions

Hard boundaries for this project. Each entry is a commitment, not a preference — re-read before proposing changes that touch its area.

Use `/rota-decide` to capture a new decision. `/rota-work`, `/rota-debug`, `/rota-plan`, `/rota-refactor`, `/rota-review`, and `/rota-vision` consult this file when its topics are relevant.

## UI & CSS

### No screen reader announcements for match events or canvas content

New work adds no screen reader announcements for match events and no reader texts for canvas content or effects.

*Why.* A match is real-time and visual, and it has no sound cues for the ball, so a player who depends on a screen reader cannot play a rally. Each such text costs a string in eight languages, a translator note and a test, with no user. Maintainer decision, 2026-12-17.

**Forbids.** `aria-live` or `role="status"` regions that speak match events (points, set or match point, serve, effects); hidden reader-only texts for the court, the ball, the wobbles or HUD elements drawn on the canvas; acceptance lines that ask for them.

**Permits.** Names and roles for controls, focus order, and readable menus, shop, account and legal screens; status lines in menus and on pause and end screens that sighted players read too; text alternatives for images in menus, for example the QR code. Existing announcements stay; nobody removes them as separate work.

<!-- 2026-12-17 -->

