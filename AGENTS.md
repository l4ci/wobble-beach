# AGENTS.md

<!-- rota-skills-start -->
## rota

This project uses rota for backlog tracking, planning, and skill orchestration. State lives in `.rota/` — most content is tracked (backlog, knowledge, decisions, plans, designs, milestones) so it travels with the repo. Only `.rota/status.json`, `.rota/repos.json`, `.rota/config.local.json`, `.rota/handoff/`, `.rota/debug/`, `.rota/review/`, `.rota/qa-runs/`, `.rota/verdicts.json`, `.rota/gate-audit.jsonl`, `.rota/ledger.jsonl`, `.rota/flakes.jsonl`, `.rota/bugreports.jsonl`, `.rota/train-cache.json`, `.rota/workers.json`, `.rota/receipts.json`, `.rota/**/knowledge-hits.jsonl*`, `.rota/**/*.proof` (file-mode proof rows), and `.rota/**/*.lock` files are gitignored. Use the skills and `rota` verbs to update tracked content (never edit by hand). Edit canonical sources (`skills/`, `cmd/`, `internal/`, `docs/`, `test/`) for skill changes.

**Capture & pick** — `/rota-capture` (with `--remove <ID>` to delete items; offers to hand off to `/rota-work`), `/rota-pause`
**Plan & build** — `/rota-brainstorm`, `/rota-plan`, `/rota-spike`, `/rota-work` (no argument reconciles active work and suggests the next item; `--preview` for read-only peek), `/rota-debug`
**Rounds** — `/rota-orchestrate` (run a parallel round as the orchestrator), `/rota-answer` (put pending decisions to the maintainer one by one)
**Review & ship** — `/rota-review`, `/rota-qa` (opt-in gate via `ship.qa`), `/rota-ship` (`--undo` to roll back the last cycle)
**Persist** — `/rota-learn` (durable knowledge; `--term <name>` for glossary), `/rota-decide` (hard boundaries — manual only)
**Vision & maps** — `/rota-vision`, `/rota-refactor`
**Maintenance** — `/rota-release`, `/rota-bugreport` (file rota's own mistakes upstream; nothing is filed without your yes), `/rota-docs` (maintain public docs: scaffold, after-work, restructure), `/rota-init` (suggest config values from the project, confirmed one by one). Setup and upkeep are `rota` verbs: `rota init`, `rota config`, `rota update`, `rota migrate`

Before acting on work that touches a topic listed in `## Project Knowledge`, `## Project Decisions`, or `## Project Vision`, pull only the relevant sections:

- `rota knowledge query <topic>…`
- `rota decisions query <topic>…`
- `rota glossary read <term>…` (terms live as nested-bullet entries under `## Glossary` in `.rota/KNOWLEDGE.md`)
- `rota milestone active` (then `rota backlog ids --milestone <id>` per active milestone)
<!-- rota-skills-end -->

<!-- rota-knowledge-start -->
## Project Knowledge

Durable learnings live in `.rota/KNOWLEDGE.md`. Consult it when work touches these topics:

- Glossary

<!-- rota-knowledge-end -->

<!-- rota-vision-start -->
## Project Vision

Active milestones live in `.rota/MILESTONES.md` (detail in the tracking issues (`rota milestone show MNN`)). Tag captured items with their milestone via the `Milestone:` field where applicable.

- **M01** — Online-Duell über WebRTC (depends: —)
<!-- rota-vision-end -->

<!-- rota-decisions-start -->
## Project Decisions

Hard boundaries live in `.rota/DECISIONS.md`. Consult them before acting on work that touches these topics:

- _(no decisions yet — run `/rota-decide` to capture a hard boundary)_

<!-- rota-decisions-end -->

<!-- rota-map-start -->
## Project Map

Subsystems live in `.rota/MAP.md` (detail in `.rota/map/<name>.md`). Pull with `rota map query <name>`.

- _(no subsystems yet — write `.rota/map/<name>.md` as you discover subsystems)_
<!-- rota-map-end -->

<!-- rota-qa-start -->
## Project QA

QA strategies live in `.rota/QA.md` (detail in `.rota/qa/<target>.md`). Pull with `rota qa query <target>`. `/rota-qa run` consumes these; the skill never hardcodes runners.

- _(no QA strategy yet — run `/rota-qa first-run` to scaffold)_
<!-- rota-qa-end -->
