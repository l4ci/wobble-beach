---
name: 2v2-towers
branch: spike/2v2-towers
status: done
finished: 2026-12-28
created: 2026-12-28
---

# spike/2v2-towers

## Question

Does 2v2 with towers work at size factor 0.7 on one device: do four wobbles fit, is a tower at the net too strong, and does a frame stay affordable on a slow phone?

## What was tried

Branch `spike/2v2-towers` (not for the merge), cut from `92e15a354`:

- `src/sim`: places 0 to 3 with side `place & 1`, a wider court in `MatchConfig.team`, the tower rules in `tower.ts`, and a simple split of the ball between two bots.
- `trial/`: a playable page, scripted people for the measurement, and a comparison of two-player matches with the base.
- `tests/unit/sim/tower-trial.test.ts`: seven rule tests (AC-2 to AC-5, AC-7, a held jump, two linked sims).
- 1,000 seeded matches per number, sides alternate, moves on. "Tower" is a pair that keeps a tower at the net. "No tower" is the same script on two legs each.

## Findings

- **0.7 fits.** Four wobbles, a tower and the ball stay readable at 844x390 and 1280x800. Sizes on the court: wobble 65 px, net 127, tower 130, on a crouched player 100, as in the ticket. On an 844x390 phone a wobble is about 42 px high.
- **0.7 needs no scaled numbers.** A court of 800/0.7 at normal sizes, drawn at 0.7, is the same thing. Only the court width and the net position change in the sim.
- **A tower at the net is too strong.** It wins 95.0 % of matches (61 % of points) against the same pair without one, and 81.0 % when it forms only for the block. With a take-off from a head of 0.6 it wins 72.1 %, with 0.5 it wins 50.1 %. A zone of 180 px at the net without towers does not help (94.8 %). The script is fair: without the moves and without a tower it wins 53.2 % against the bots it copies. It is a script, not a person.
- **Bots are usable, not good.** Two equal bot teams win 50.0 % and 48.3 % (Medium, Hard). But 41 % of points on Medium end with a fourth touch, because a bot juggles the ball alone on the longer half.
- **A held jump breaks the tower.** The game repeats a held jump on every landing, so a player bounced off the head at once. A jump from a head needs a new press.
- **A frame is affordable.** Median drawing time with two and four wobbles, CPU slowed: 1.0 to 1.1 ms and 1.2 to 1.3 ms (4x, 844x390), 1.7 and 2.1 ms (6x, 844x390), 1.7 to 1.9 and 2.3 ms (6x, 1280x800). The sim step has a median under 0.05 ms in every case. At 4x both hold 60 frames per second. At 6x on the phone size, four wobbles gave 119 to 128 frames in 2.5 s, two gave 138. This is a slowed desktop browser without a graphics card, not a phone.
- **Two-player matches are unchanged.** 300 seeded matches (2,265,202 ticks) give the same hash over all checksums, events and final states as the base. The golden and checksum tests pass.
- **First load.** With nothing loaded late the trial costs 1,173 bytes. The largest row of the base is 556,981 of 560,190.

## Decision

viable, if a jump from a head is weaker than one from the sand

## Recommended approach

Six slices, in the plan on issue #3000. Places instead of a second sim, a wider court instead of scaled numbers, tower rules and team bots behind a port that loads with the mode. The maintainer chooses the take-off from a head after playing the trial page.
