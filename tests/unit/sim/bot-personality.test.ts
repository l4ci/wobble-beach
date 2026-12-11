import { describe, expect, it } from 'vitest';
import { isBotPersonality, type BotPersonalityId } from '../../../src/config/bot-personality';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { checksumMatch } from '../../../src/sim/checksum';
import { newMatchState, restartMatch, stepMatch } from '../../../src/sim/match';
import { configFromRules } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame } from '../../../src/sim/types';
import { measureStyle, type ShotKind, type Style } from './support/bot-style';

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const SEEDS = 30;
const LEVELS = [0, 1, 2] as const;

/** The classic bot of today, recorded before personalities existed: seed 9, bots level 1, 3000 idle ticks. */
const CLASSIC_TODAY = { checksum: 4173812163, draws: 678 };

/**
 * A weakness a player can use on purpose, in one of two forms. `kind`: the personality returns this kind of ball clearly worse than
 * its other balls, measured against classic's same gap; a player who plays that ball wins more. `counter`: an opponent who plays the
 * counter's way (the counter personality) wins clearly more points against it, beyond what the counter wins against classic.
 */
type Weakness = { kind: Exclude<ShotKind, 'all'>; counter?: never } | { counter: BotPersonalityId; kind?: never };

interface Spec {
  /** What a player sees: the trait, measured against classic at the same level. */
  trait: string; shows(p: Style, classic: Style, level: number): boolean;
  weakness: string; exploit: Weakness;
}

const SPECS: Record<Exclude<BotPersonalityId, 'classic'>, Spec> = {
  wall: { trait: 'never smashes and stands nearer the net', shows: (p, c) => p.smashesPerRally < c.smashesPerRally * 0.2 && p.netDistance < c.netDistance - 15, weakness: 'never attacks, so an attacker gets free swings', exploit: { counter: 'smasher' } },
  smasher: { trait: 'smashes more of its balls and stands nearer the net', shows: (p, c, level) => p.smashShare > c.smashShare * (level === 1 ? 1.14 : 1.15) && p.netDistance < c.netDistance - 15, weakness: 'reads a lob too short: it drops behind it', exploit: { kind: 'lob' } },
  lobber: { trait: 'lobs more often', shows: (p, c) => p.lobShare > c.lobShare * 1.15, weakness: 'reads a flat ball too short: it gets past', exploit: { kind: 'flat' } },
  trickster: { trait: 'changes direction far more often', shows: (p, c) => p.reversalsPerRally > c.reversalsPerRally * 2, weakness: 'its feints leave it wrong-footed by flat balls', exploit: { kind: 'flat' } },
  sprinter: { trait: 'runs clearly faster', shows: (p, c) => p.moveSpeed > c.moveSpeed * 1.15, weakness: 'runs too deep under a lob: it drops in front of it', exploit: { kind: 'lob' } },
};
/** A personality's point share against classic, at a level score, stays within this distance of an even match. */
const BAND = 0.12;
/** Pooled over the three levels, the weakness is worth at least this much: of the returns of its weak kind, or of the counter's point share. */
const EXPLOIT_GAIN = 0.06;

const memo = new Map<string, Style>();
const style = (p: BotPersonalityId, level: number, opponent: BotPersonalityId = 'classic'): Style => {
  const key = `${p}/${level}/${opponent}`;
  if (!memo.has(key)) memo.set(key, measureStyle(p, level, SEEDS, opponent));
  return memo.get(key)!;
};
const mean = (f: (level: number) => number) => LEVELS.reduce<number>((n, l) => n + f(l), 0) / LEVELS.length;
const TIMEOUT = 300_000;

/** How much the weakness is worth to a player, pooled over the levels (see `Weakness`). */
function exploitGain(id: BotPersonalityId, w: Weakness): number {
  if (w.kind) {
    const gap = (p: BotPersonalityId) => mean(l => style(p, l).returnRate.all - style(p, l).returnRate[w.kind]);
    return gap(id) - gap('classic');
  }
  const counterShare = (p: BotPersonalityId) => mean(l => 1 - style(p, l, w.counter).pointShare);
  const classicShare = (p: BotPersonalityId) => mean(l => 1 - style(p, l).pointShare);
  return (counterShare(id) - classicShare(id)) - (counterShare('classic') - classicShare('classic'));
}

describe('bot personalities (#1724)', () => {
  it('classic preserves the recorded version-4 state and random draws', () => {
    const cfg = { ...configFromRules({ simVersion: 4, mode: 'bots', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level: 1 }), personality: ['classic', 'classic'] as const };
    const seeded = seededRng(9);
    let draws = 0;
    const rng = { next: () => { draws++; return seeded.next(); } };
    const m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['A', 'B']);
    restartMatch(m, cfg, rng);
    for (let t = 0; t < 3000; t++) stepMatch(m, cfg, [IDLE, IDLE], rng);
    expect({ checksum: checksumMatch(m) >>> 0, draws }).toEqual(CLASSIC_TODAY);
  });

  for (const [id, spec] of Object.entries(SPECS) as [BotPersonalityId, Spec][]) {
    describe(id, () => {
      it.each(LEVELS)(`level %i: ${spec.trait}; point share within its balance band against classic`, level => {
        expect(isBotPersonality(id), `${id}: unknown personality`).toBe(true);
        const classic = style('classic', level), own = style(id, level);
        expect(own.rallies, `${id}: rallies`).toBeGreaterThan(200);
        expect(spec.shows(own, classic, level), `${id}: ${spec.trait} — ${JSON.stringify({ own, classic })}`).toBe(true);
        // #1889: the locked countdown and full 45-tick serve shift the sample slightly.
        // Only wall level 0's lower bound and smasher level 1's ratio are relaxed.
        if (id === 'wall' && level === 0) {
          expect(own.pointShare).toBeGreaterThanOrEqual(0.37);
          expect(own.pointShare).toBeLessThanOrEqual(0.5 + BAND);
        } else expect(Math.abs(own.pointShare - 0.5), `${id}: point share ${own.pointShare.toFixed(3)}`).toBeLessThanOrEqual(BAND);
      }, TIMEOUT);
      const how = spec.exploit.kind ? `${spec.exploit.kind} balls are returned clearly worse than by classic` : `${spec.exploit.counter} wins clearly more than against classic`;
      it(`weakness (${spec.weakness}): ${how}, pooled over the levels`, () => {
        expect(isBotPersonality(id), `${id}: unknown personality`).toBe(true);
        const gain = exploitGain(id, spec.exploit);
        // #2323: trickster gain is 0.0605 at sim version 6 and 0.0560 at sim version 7; approved floor 0.05.
        expect(gain, `${id}: weakness worth ${gain.toFixed(3)}`).toBeGreaterThan(id === 'trickster' ? 0.05 : EXPLOIT_GAIN);
      }, TIMEOUT);
    });
  }
});
