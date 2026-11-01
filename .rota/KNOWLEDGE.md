# Knowledge

Durable learnings captured from sessions — gotchas, conventions, constraints, and hard-won debugging insights. Grouped by topic, newest first within each topic.

Use `/rota-learn` at the end of a session to capture new learnings. `/rota-work` consults this file when its topics are relevant to the task.

## Build & Tooling

- **Port 4173 belongs to the merge gate** — rota worker gate/train serve the preview on 4173; a worker's visual run must use PORT=$ROTA_PORT_BASE, and the orchestrator guards every gate with a while lsof -t -i :4173 loop, or two Playwright runs red each other. <!-- paths: ["playwright.config.ts"] --> <!-- 2026-11-02 sha:7f9169e -->
- **Shared checkout node_modules lacks the server deps** — The shared checkout's node_modules has no pg or @fastify/rate-limit, and pnpm wants to purge it before every run; without a TTY pnpm install aborts (ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY). Workers and gates run pnpm --config.verify-deps-before-run=false check and treat a failing @wobble/server typecheck as environment; a scratch worktree under /tmp installs fine with pnpm install --offline --frozen-lockfile. Fix for good: run pnpm install interactively in the checkout when no worker is testing. <!-- paths: ["package.json","pnpm-workspace.yaml"] --> <!-- 2026-11-02 sha:7f9169e -->
## Glossary

_(no terms yet — use `/rota-learn --term <name>` to capture project terminology)_

## Rounds

- **Review record format pitfalls** — rota verdict add rejects item verdicts other than PASS/CONCERNS/FAIL (never CONCERN) and ids with a leading #; its provenance check reads any 'orchestrator relay round N' string under ## Approvals as a citation, so write 'None (only the assignment brief; no relay was sent)' when there was none. A merge commit on the PR branch moves the head: verdicts must be re-recorded at the new sha after a delta check. <!-- 2026-11-02 -->
- **milestone-check only sees on-milestone issues** — rota release milestone-check reads clear as soon as every issue labelled on-milestone/MNN is closed, so a milestone with unplanned slices (M01 after slice 1) would be merged and closed as shipped by /rota-release. Capture the next slice's issues (rota plan --milestone --slice, then the child issues) before a release, and read the plan's slice list, not the check. <!-- 2026-11-02 -->
- **worker done refuses without a proof row at HEAD** — rota worker done needs a PASS test.fast proof row at the current HEAD; a PNG-only ref commit after the pnpm check run makes the slot read blocked ('136 has no PASS proof row at <sha>'). Relay: re-run pnpm check at HEAD, then done again; the orchestrator can still gate the PR from the recorded verdicts. <!-- 2026-11-02 -->
- **Milestone gates need the milestone checked out** — The autopilot cannot gate a PR against milestone/MNN; check that branch out in the shared checkout (git checkout -q milestone/MNN) before rota worker gate --base milestone/MNN, and go back to main afterwards because another session shares the checkout. <!-- 2026-11-02 -->
- **The autopilot gates and merges on its own** — Under autonomy auto the watch --autopilot tick gates and merges every PR with fresh verdicts; an orchestrator train started afterwards reports them STALE 'its work is already on main', which means landed, not bounce. It also keeps assigning candidates: before a wind-down re-arm the plain rota round watch (no --autopilot) or it fills the slots you are trying to drain. <!-- 2026-11-02 -->
## Visual Tests

- **Known ref noise and one flaky rewrite** — inventory-* and onboarding-* ratios of 0.0003 to 0.0009 are render noise under the 0.001 tolerance, not drift. pnpm test:visual:refs once rewrote inventory-desktop.png from a flaky render (camera tween not awaited); check the diff ratio of a renewed ref before committing it. <!-- paths: ["tests/visual/__refs__/**"] --> <!-- 2026-11-02 -->
- **Conflicting PNG refs are regenerated, never picked** — When two PRs renew the same ref, the merge conflict on the PNG has no right side: merge main, regenerate exactly those refs on the merged tree (PORT=$ROTA_PORT_BASE), commit them in a PNG-only commit, then re-run the suite. Happened twice in round 1 (PR 147 against #135/#113 and against #165). <!-- paths: ["tests/visual/__refs__/**"] --> <!-- 2026-11-02 -->
- **Refs under tolerance can hide a real change** — A scenario that stays below 0.001 is not proof that nothing changed: in #115 the sunglasses never appeared in any ref, so the worker's claim 'no scenario renders X' was wrong. Check tests/visual/presets.ts and scenarios.ts for what a scenario actually seeds before accepting such a claim; renew refs only in an own PNG-only commit. <!-- paths: ["tests/visual/**"] --> <!-- 2026-11-02 sha:7f9169e -->
