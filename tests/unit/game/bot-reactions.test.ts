import { describe, expect, it } from 'vitest';
import { BOT_REACT_CHANCE, botReaction, createBotReactions } from '../../../src/game/bot-reactions';
import { createReactions } from '../../../src/game/reactions';
import { seededRng } from '../../../src/sim/rng';
import type { SimEvent } from '../../../src/sim/events';

describe('botReaction', () => {
  const allowed = { start: ['wave'], won: ['target', 'laugh'], lost: ['sad'], rally: ['thumbs'], end: ['handshake'] } as const;
  it('maps each event only to its fitting emojis', () => {
    const rng = seededRng(7);
    for (const event of Object.keys(allowed) as (keyof typeof allowed)[]) {
      const seen = new Set<string>();
      for (let i = 0; i < 400; i++) { const id = botReaction(event, () => rng.next()); if (id) seen.add(id); }
      expect([...seen].every(id => (allowed[event] as readonly string[]).includes(id))).toBe(true);
      expect(seen.size).toBe(allowed[event].length);
    }
  });
  it('fires about once in four events', () => {
    const rng = seededRng(11);
    let hits = 0;
    for (let i = 0; i < 4000; i++) if (botReaction('won', () => rng.next())) hits++;
    expect(hits / 4000).toBeGreaterThan(BOT_REACT_CHANCE - 0.03);
    expect(hits / 4000).toBeLessThan(BOT_REACT_CHANCE + 0.03);
  });
});

describe('createBotReactions', () => {
  const point = (winner: 0 | 1): SimEvent => ({ kind: 'point', winner, reason: 'ground', greedy: false, x: 0, y: 0 });
  const always = () => 0;   // every event passes the chance roll and picks the first choice
  function rig(opts: { enabled?: boolean; bots?: [boolean, boolean] } = {}) {
    const reactions = createReactions();
    let now = 0;
    const bots = createBotReactions({ reactions, rand: always, now: () => now, enabled: () => opts.enabled ?? true, isBot: s => (opts.bots ?? [false, true])[s] });
    return { reactions, bots, at: (n: number) => { now = n; } };
  }
  const stats = (rally: number) => ({ stats: { rally } } as never);

  it('the bot greets at the match start, reacts to its points and the match end; humans never', () => {
    const t = rig();
    t.bots.observe([{ kind: 'serveStart' }], stats(0));
    expect(t.reactions.bubble(1, 0)?.id).toBe('wave');
    expect(t.reactions.bubble(0, 0)).toBeNull();
    t.at(5000);
    t.bots.observe([point(1)], stats(0));
    expect(t.reactions.bubble(1, 5000)?.id).toBe('target');
    t.at(10000);
    t.bots.observe([point(0)], stats(0));
    expect(t.reactions.bubble(1, 10000)?.id).toBe('sad');
    t.at(20000);
    t.bots.observe([{ kind: 'gameOver', winner: 0 }], stats(0));
    expect(t.reactions.bubble(1, 20000)?.id).toBe('handshake');
  });

  it('a long rally earns a thumbs up before the point reaction', () => {
    const t = rig();
    t.bots.observe([], stats(12));
    t.bots.observe([point(0)], stats(0));
    // both reactions went through the same gate: thumbs, then the 'lost' reaction replaced the bubble
    expect(t.reactions.bubble(1, 0)?.id).toBe('sad');
    const short = rig();
    short.bots.observe([], stats(4));
    short.bots.observe([point(1)], stats(0));
    expect(short.reactions.bubble(1, 0)?.id).toBe('target');
  });

  it('obeys the spam gate', () => {
    const t = rig();
    for (let i = 0; i < 3; i++) t.bots.observe([point(1)], stats(0));   // 3 sends: locked for 2 s
    t.bots.observe([point(0)], stats(0));
    expect(t.reactions.bubble(1, 0)?.id).toBe('target');
  });

  it('stays silent when disabled (purist)', () => {
    const t = rig({ enabled: false });
    t.bots.observe([{ kind: 'serveStart' }, point(1)], stats(0));
    expect(t.reactions.bubble(1, 0)).toBeNull();
  });
});
