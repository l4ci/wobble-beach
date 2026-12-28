import { RUN_MAX_STEP, type RunBonusId } from '../config/run-bonuses';
import { newRun, runAfterMatch, runGivenUp, runPick, runRivalAt, runStep, type RunState } from '../game/run';
import { selectRunMatch, type RunOutcome } from '../game/run-match';
import type { Session } from '../game/state';
import { t } from '../i18n';
import type { BonusRunCourse, RunRivalView, RunView } from '../ui/contracts/bonus-run';

export interface BonusRunDeps {
  session: Session;
  seed(): number;
  /** Another bot match is open and closes the start; says why. */
  closed(): boolean;
  startMatch(): void;
}

/** The Bonus Run of this visit (#2976), in memory: which match is due, what was picked, what the screen shows. */
export function createBonusRun(d: BonusRunDeps): BonusRunCourse {
  /** The seed of the next run, drawn ahead: the start card shows its rivals. */
  let seed = d.seed(), run: RunState | null = null, last: RunOutcome | null = null, owner: string | undefined;
  /** A run belongs to the profile that started it. */
  const own = (): RunState | null => { if (run && owner !== d.session.profile?.id) { run = null; last = null; } return run; };
  const rival = (of: number, step: number): RunRivalView => { const { person, color } = runRivalAt(of, step, d.session.playerColor); return { name: t(person.nameKey), skin: person.skin, color }; };
  const rivals = (of: number, n: number): RunRivalView[] => Array.from({ length: n }, (_, i) => rival(of, i + 1));
  const step = (r: RunState): number => Math.min(runStep(r), RUN_MAX_STEP);
  function play(): void {
    const r = own();
    if (!r || r.over || r.offer || d.closed()) return;
    selectRunMatch(d.session, { rules: { v: 1, step: step(r), picks: [...r.picks] }, rival: runRivalAt(r.seed, step(r), d.session.playerColor) });
    d.startMatch();
  }
  return {
    play,
    view(): RunView {
      const r = own(), score = (last?.score ?? [0, 0]).join(' : ');
      if (!r) return { kind: 'start', rivals: rivals(seed, 10) };
      const next = rival(r.seed, step(r)), { picks } = r;
      if (r.over) return { kind: 'result', wins: r.wins, beaten: rivals(r.seed, r.wins), last: next, gaveUp: last?.end === 'gaveUp', score, picks };
      if (r.offer) return { kind: 'cards', beaten: rival(r.seed, r.wins).name, score, next: next.name, offer: r.offer, picks };
      return { kind: 'due', again: last?.end === 'lost' ? score : null, next, picks };
    },
    start() {
      if (d.closed()) return;
      run = newRun(seed); seed = d.seed(); last = null; owner = d.session.profile?.id;
      play();
    },
    take(id: RunBonusId) { const r = own(); if (!r) return; run = runPick(r, id); if (run !== r) play(); },
    match: () => ({ step: run ? step(run) : 1, picks: run?.picks ?? [] }),
    left(outcome) {
      const r = own();
      if (!r || outcome.end === 'left') return false;
      last = outcome;
      run = outcome.end === 'gaveUp' ? runGivenUp(r) : runAfterMatch(r, outcome.end === 'won');
      if (outcome.end !== 'won' || run.offer) return false;
      play();
      return true;
    },
  };
}
