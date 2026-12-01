import { describe, expect, it } from 'vitest';
import { isBotPersonality, type BotPersonalityId } from '../../../src/config/bot-personality';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { checksumMatch } from '../../../src/sim/checksum';
import { newMatchState, restartMatch, stepMatch } from '../../../src/sim/match';
import { configFromRules } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame } from '../../../src/sim/types';
import { measureStyle, type Script, type Style } from './support/bot-style';

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const SEEDS = 30;
const LEVELS = [0, 1, 2] as const;

/** The classic bot of today, recorded before personalities existed: seed 9, bots level 1, 3000 idle ticks. */
const CLASSIC_TODAY = { checksum: 4173812163, draws: 678 };

interface Spec {
  /** What a player sees: the trait, measured against classic at the same level. */
  trait: string; shows(p: Style, classic: Style): boolean;
  /** The personality an opponent plays to exploit the weakness switch; over the three levels it wins clearly more points than classic does. */
  counter: BotPersonalityId; weakness: string;
  /** The counter's script (`support/bot-style.ts`); default: it plays as its personality. */
  script?: Script;
}

const SPECS: Record<Exclude<BotPersonalityId, 'classic'>, Spec> = {
  wall: { trait: 'never smashes and stands nearer the net', shows: (p, c) => p.smashesPerRally < c.smashesPerRally * 0.2 && p.netDistance < c.netDistance - 15, counter: 'smasher', weakness: 'no attack jump: hard balls get through' },
  smasher: { trait: 'smashes far more often', shows: (p, c) => p.smashesPerRally > c.smashesPerRally * 1.25, counter: 'lobber', weakness: 'jumps too early at a falling lob' },
  lobber: { trait: 'lobs more often', shows: (p, c) => p.lobShare > c.lobShare * 1.15, counter: (process.env.LC ?? 'classic') as BotPersonalityId, script: (process.env.LS || undefined) as Script | undefined, weakness: 'reacts late to fast flat balls' },
  trickster: { trait: 'changes direction far more often', shows: (p, c) => p.reversalsPerRally > c.reversalsPerRally * 2, counter: 'smasher', weakness: 'feints leave it late for hard balls' },
  sprinter: { trait: 'runs clearly faster', shows: (p, c) => p.moveSpeed > c.moveSpeed * 1.15, counter: 'smasher', weakness: 'sloppy aim: hard balls punish it' },
};
/** A personality's point share against classic, at a level score, stays within this distance of an even match. */
const BAND = 0.12;
/** Pooled over the three levels, a counter wins at least this much more of the points than classic does against the same personality. */
const COUNTER_GAIN = 0.04;

const memo = new Map<string, Style>();
const style = (p: BotPersonalityId, level: number, opponent: BotPersonalityId = 'classic', script?: Script): Style => {
  const key = `${p}/${level}/${opponent}/${script ?? ''}`;
  if (!memo.has(key)) memo.set(key, measureStyle(p, level, SEEDS, opponent, script));
  return memo.get(key)!;
};
const TIMEOUT = 300_000;

describe('bot personalities (#1724)', () => {
  it('classic plays exactly as the bot of today: same state, same random draws', () => {
    const cfg = { ...configFromRules({ mode: 'bots', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level: 1 }), personality: ['classic', 'classic'] as const };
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
      it.each(LEVELS)(`level %i: ${spec.trait}; point share within ±${BAND} of even against classic`, level => {
        expect(isBotPersonality(id), `${id}: unknown personality`).toBe(true);
        const classic = style('classic', level), own = style(id, level);
        expect(own.rallies, `${id}: rallies`).toBeGreaterThan(200);
        expect(spec.shows(own, classic), `${id}: ${spec.trait} — ${JSON.stringify({ own, classic })}`).toBe(true);
        expect(Math.abs(own.pointShare - 0.5), `${id}: point share ${own.pointShare.toFixed(3)}`).toBeLessThanOrEqual(BAND);
      }, TIMEOUT);
      it(`weakness (${spec.weakness}): ${spec.counter} wins clearly more points than classic, pooled over the levels`, () => {
        expect(isBotPersonality(id), `${id}: unknown personality`).toBe(true);
        const mean = (f: (level: number) => number) => LEVELS.reduce<number>((n, l) => n + f(l), 0) / LEVELS.length;
        const plain = mean(l => 1 - style(id, l).pointShare), countered = mean(l => 1 - style(id, l, spec.counter, spec.script).pointShare);
        expect(countered, `${id}: ${spec.counter} wins ${countered.toFixed(3)}, classic ${plain.toFixed(3)}`).toBeGreaterThan(plain + COUNTER_GAIN);
      }, TIMEOUT);
    });
  }
});
