import { RUN_MAX_STEP, runVersion, type RunCard, type RunChoice } from '../config/run-bonuses';
import { newRun, runAfterMatch, runBack, runChoices, runGivenUp, runPick, runRivalAt, runStep, runStopped, type RunState } from '../game/run';
import { runMatch, selectRunMatch, type RunOutcome, type RunRival } from '../game/run-match';
import type { Session } from '../game/state';
import { t } from '../i18n';
import { createBonusRunStore, type StoredRun } from '../storage/bonus-run';
import type { KeyValueStore } from '../storage/kv-repository';
import type { OpenMatch } from '../storage/open-match';
import type { Rng } from '../sim/rng';
import type { BonusRunCourse, RunRivalView, RunView } from '../ui/contracts/bonus-run';

export interface BonusRunDeps {
  session: Session;
  kv: KeyValueStore;
  /** The profiles of the collection: the run of any other one has no owner. */
  profileIds(): readonly string[];
  seed(): number;
  /** Another bot match is open and closes the start; says why. */
  closed(): boolean;
  startMatch(): void;
  /** The open match of the shown profile, when it is one of a run. */
  openRun(): OpenMatch | null;
  /** Goes on with that match, or forgets it. */
  continueOpen(): void;
  closeOpen(): void;
  /** The most wins of the shown profile in one run, and a new number that may be higher. */
  best(): number;
  noteBest(wins: number): void;
}
export interface BonusRun extends BonusRunCourse {
  /** The match of the run ended: stored at once, before the open match goes, so a reload can neither repeat nor lose it. */
  ended(outcome: RunOutcome): void;
  /** What that match paid, with the gold of a new level: the result shows the sum of the run. */
  paid(award: { readonly gold: number; readonly xp: number; readonly levelGold?: number; readonly card?: { readonly gold: number; readonly xp: number } } | null): void;
  /** The run that goes on, or null. */
  running(): RunState | null;
  /** The player ends the run between two matches. */
  stop(): void;
  /** The server has not confirmed the run up to here (#3118): it goes on from match `from`, with the bonuses it had there, or is over (null). */
  backTo(from: number | null): void;
  /** The rival of a stored match, or null when the run is not at this match. */
  rivalOf(open: OpenMatch): RunRival | null;
}
/** The parts of the app the run works with, handed over as they are: this module is loaded late, the start screen pays for each line there. */
export interface BonusRunHost {
  S: Session; kv: KeyValueStore; rng: Rng;
  openMatches: { entry(): OpenMatch | null; close(): void };
  profiles: { recordRunBest(wins: number): void };
  session: { openClosesStart(): boolean; startMatch(): unknown; continueOpenMatch(): void };
}
export const wireBonusRun = ({ S, kv, rng, openMatches, profiles, session }: BonusRunHost): BonusRun => createBonusRun({
  session: S, kv, profileIds: () => S.profiles.map(p => p.id), seed: () => Math.floor(rng.next() * 0x100000000),
  closed: () => session.openClosesStart(), startMatch: () => { session.startMatch(); },
  openRun: () => { const m = openMatches.entry(); return m?.variant?.kind === 'run' ? m : null; },
  continueOpen: () => { session.continueOpenMatch(); }, closeOpen: () => { openMatches.close(); },
  best: () => (S.profile && S.stats[S.profile.id]?.runBest) ?? 0, noteBest: wins => { profiles.recordRunBest(wins); },
});

const step = (r: RunState): number => Math.min(runStep(r), RUN_MAX_STEP);
/** Whether the match `at` of a run with these rules is the one that is due. */
const isDue = (r: RunState, at: { seed: number; again?: boolean }, m: { step: number; picks: readonly string[]; card?: RunCard } | undefined): boolean => !r.over && !r.offer && at.seed === r.seed && !!at.again === r.usedSecondChance && m?.step === step(r) && m.picks.join() === r.picks.join() && (m.card ?? null) === r.card;
const fits = (r: RunState, { variant: v, replay }: OpenMatch): boolean => v?.kind === 'run' && isDue(r, v, replay.rules.run);

/** The course of a Bonus Run (#2976): which match is due, what was picked, what the screen shows. Each step is stored on the device. */
export function createBonusRun(d: BonusRunDeps): BonusRun {
  const store = createBonusRunStore(d.kv);
  store.keepOnly(d.profileIds());
  /** The seed of the next run, drawn ahead: the start card shows its rivals. */
  let seed = d.seed();
  /** What the store does not hold: the result of a finished run until the next one starts, or a run the store refused. */
  let held: { owner: string; stored: StoredRun } | null = null;
  /** Whether the last match that ended moved the run on. */
  let counted = false;
  const owner = (): string => d.session.profile?.id ?? '';
  const own = (): StoredRun | null => { const id = owner(); return held?.owner === id ? held.stored : store.get(id); };
  function save(stored: StoredRun): void {
    const id = owner();
    if (stored.run.over) store.remove(id);
    held = !stored.run.over && store.put(id, stored) ? null : { owner: id, stored };
  }
  const rivalAt = (of: number, n: number): RunRival => runRivalAt(of, n, d.session.profile?.color ?? d.session.playerColor);   // the match start takes the colour of the profile too
  const rival = (of: number, n: number): RunRivalView => { const { person, color } = rivalAt(of, n); return { name: t(person.nameKey), skin: person.skin, color }; };
  const rivals = (of: number, n: number): RunRivalView[] => Array.from({ length: n }, (_, i) => rival(of, i + 1));
  /** The open match, when it is the one of the run that is due. */
  const openDue = (r: RunState): OpenMatch | null => { const m = d.openRun(); return m && fits(r, m) ? m : null; };
  function play(): void {
    const r = own()?.run;
    if (!r || r.over || r.offer) return;
    if (openDue(r)) { d.continueOpen(); return; }
    if (d.openRun()) d.closeOpen(); else if (d.closed()) return;
    const next = rivalAt(r.seed, step(r));
    selectRunMatch(d.session, { seed: r.seed, again: r.usedSecondChance, rules: { v: runVersion(step(r)), step: step(r), picks: [...r.picks], arena: next.arena, ...(r.card && { card: r.card }) }, rival: next });
    d.startMatch();
  }
  return {
    play,
    view(): RunView {
      const s = own();
      if (!s) return { kind: 'start', rivals: rivals(seed, 10), best: d.best() };
      const { run: r, last } = s, score = (last?.score ?? [0, 0]).join('\u00a0:\u00a0'), next = rival(r.seed, step(r)), { picks } = r;
      if (r.over) return { kind: 'result', wins: r.wins, beaten: rivals(r.seed, r.wins), last: next, end: last?.end === 'gaveUp' || last?.end === 'stopped' ? last.end : 'lost', score, picks, gold: s.gold, xp: s.xp, cards: s.cards, before: s.before, best: Math.max(s.before, r.wins), newBest: r.wins > s.before };
      if (r.offer) return { kind: 'cards', beaten: rival(r.seed, r.wins).name, score, next: next.name, offer: runChoices(r), picks };
      return { kind: 'due', again: last?.end === 'lost' ? score : null, open: openDue(r) !== null, next, picks, card: r.card };
    },
    start() {
      if (d.openRun()) d.closeOpen(); else if (d.closed()) return;
      save({ run: newRun(seed), last: null, before: d.best(), gold: 0, xp: 0, cards: { gold: 0, xp: 0 } });
      seed = d.seed();
      play();
    },
    take(id: RunChoice) { const s = own(); if (!s) return; const run = runPick(s.run, id); if (run !== s.run) save({ ...s, run }); },
    match: () => { const r = own()?.run; return { step: r ? step(r) : 1, picks: r?.picks ?? [] }; },
    ended({ end, score }) {
      const s = own(), m = runMatch(d.session);
      // Another tab may have played on: a match of an older state of the run then changes nothing.
      counted = !!s && !!m && isDue(s.run, m, m.rules);
      if (!s || end === 'left' || !counted) return;
      const run = end === 'gaveUp' ? runGivenUp(s.run) : runAfterMatch(s.run, end === 'won');
      if (end === 'won') d.noteBest(run.wins);
      save({ ...s, run, last: { end, score } });
    },
    paid(award) { const s = own(); if (s && counted && award) save({ ...s, gold: s.gold + award.gold + (award.levelGold ?? 0), xp: s.xp + award.xp, cards: { gold: s.cards.gold + (award.card?.gold ?? 0), xp: s.cards.xp + (award.card?.xp ?? 0) } }); },
    running() { const r = own()?.run; return r && !r.over ? r : null; },
    stop() { const s = own(); if (s && !s.run.over && !d.openRun()) save({ ...s, run: runStopped(s.run), last: { end: 'stopped', score: [0, 0] } }); },
    backTo(from) {
      const s = own();
      if (!s || s.run.over) return;
      if (from === null) { save({ ...s, run: runStopped(s.run), last: { end: 'stopped', score: [0, 0] } }); return; }
      if (from < step(s.run)) save({ ...s, run: runBack(s.run, from), last: null });
    },
    rivalOf(open) { const r = own()?.run; return r && fits(r, open) ? rivalAt(r.seed, step(r)) : null; },
  };
}
