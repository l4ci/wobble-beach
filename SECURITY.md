# Security policy

## Reporting a vulnerability

Please do not open a public issue for a security problem. Report it privately through GitHub's "Report a vulnerability" button on the Security tab of this repository, or by email to admin@volkerotto.net.

Include the affected route or file, the steps to reproduce it, and what an attacker gains. You will get a reply within a week.

## Scope

In scope: the game client in `src/`, the server in `packages/server/`, and the deployment files in `deploy/`.

Out of scope: denial of service through traffic volume, findings that need a modified client to hurt only its own player, and reports from automated scanners without a working reproduction.

Please test only against your own accounts and a local server (`docs/development.md`). Do not test against wobble-beach.gg.
