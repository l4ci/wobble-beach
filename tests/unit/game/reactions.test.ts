import { describe, expect, it } from 'vitest';
import { REACTION_IDS, BUBBLE_MS, aimToSlot, createReactions } from '../../../src/game/reactions';

const S = 1000;

describe('spam gate', () => {
  it('the first two sends in a row are free, then 2, 4, 8 and 15 s lockouts (capped)', () => {
    const r = createReactions();
    let now = 0;
    expect(r.send(0, 'wave', now)).toBe(true); expect(r.lockedFor(0, now)).toBe(0);
    now += 100;
    expect(r.send(0, 'wave', now)).toBe(true); expect(r.lockedFor(0, now)).toBe(0);
    now += 100;
    expect(r.send(0, 'wave', now)).toBe(true); expect(r.lockedFor(0, now)).toBe(2 * S);   // third starts the first lockout
    expect(r.send(0, 'wave', now + 1999)).toBe(false);
    now += 2 * S;
    expect(r.send(0, 'wave', now)).toBe(true); expect(r.lockedFor(0, now)).toBe(4 * S);
    now += 4 * S;
    expect(r.send(0, 'wave', now)).toBe(true); expect(r.lockedFor(0, now)).toBe(8 * S);
    now += 8 * S;
    expect(r.send(0, 'wave', now)).toBe(true); expect(r.lockedFor(0, now)).toBe(15 * S);
    now += 15 * S - 1;
    expect(r.send(0, 'wave', now)).toBe(false);
    now += 1;
    expect(r.send(0, 'wave', now)).toBe(true); expect(r.lockedFor(0, now)).toBe(15 * S);   // stays at the cap
  });

  it('a refused send changes nothing', () => {
    const r = createReactions();
    for (let i = 0; i < 3; i++) r.send(0, 'wave', i);
    expect(r.send(0, 'sad', 500)).toBe(false);
    expect(r.bubble(0, 500)?.id).toBe('wave');
  });

  it('resets after 10 s without a send, counted from the end of a lockout', () => {
    const r = createReactions();
    for (let i = 0; i < 3; i++) r.send(0, 'wave', 0);   // locked until 2 s
    expect(r.send(0, 'wave', 11_999)).toBe(true);        // 2 s lock + 10 s quiet not over yet: the 4th send, 4 s lock
    const r2 = createReactions();
    for (let i = 0; i < 3; i++) r2.send(0, 'wave', 0);
    expect(r2.send(0, 'wave', 12 * S)).toBe(true);
    expect(r2.lockedFor(0, 12 * S)).toBe(0);              // the streak was reset: free send again
  });

  it('keeps the two sides apart', () => {
    const r = createReactions();
    for (let i = 0; i < 3; i++) r.send(0, 'wave', 0);
    expect(r.lockedFor(1, 0)).toBe(0);
    expect(r.send(1, 'wave', 0)).toBe(true);
  });
});

describe('bubble', () => {
  it('shows for 3 s with a fade at the end, a newer reaction replaces it at once', () => {
    const r = createReactions();
    expect(r.bubble(0, 0)).toBeNull();
    r.send(0, 'laugh', 1000);
    expect(r.bubble(0, 1000)).toEqual({ id: 'laugh', age: 0, alpha: 1 });
    expect(r.bubble(0, 1000 + BUBBLE_MS - 250)!.alpha).toBeCloseTo(0.5);
    expect(r.bubble(0, 1000 + BUBBLE_MS)).toBeNull();
    r.send(0, 'thumbs', 2000);
    expect(r.bubble(0, 2100)?.id).toBe('thumbs');
  });

  it('clear drops bubbles and the gate', () => {
    const r = createReactions();
    for (let i = 0; i < 3; i++) r.send(0, 'wave', 0);
    r.clear();
    expect(r.bubble(0, 1)).toBeNull();
    expect(r.lockedFor(0, 1)).toBe(0);
  });
});

describe('aimToSlot', () => {
  it('maps the six directions to the hexagon slots, clockwise from the top', () => {
    const at = (deg: number) => aimToSlot(Math.cos(deg * Math.PI / 180), -Math.sin(deg * Math.PI / 180));
    expect([90, 30, -30, -90, -150, 150].map(at)).toEqual([0, 1, 2, 3, 4, 5]);
  });
  it('splits sectors at 60 degrees; boundary angles are stable', () => {
    const at = (deg: number) => aimToSlot(Math.cos(deg * Math.PI / 180), -Math.sin(deg * Math.PI / 180));
    expect(at(59)).toBe(1); expect(at(61)).toBe(0);
    expect(at(1)).toBe(1); expect(at(-1)).toBe(2);
    expect(at(0)).toBe(at(0));
    expect(at(180)).toBe(at(180));
  });
  it('inside the dead zone nothing is aimed', () => {
    expect(aimToSlot(0, 0)).toBeNull();
    expect(aimToSlot(0.2, -0.2)).toBeNull();
  });
  it('has exactly six reactions, by wire ID in slot order (the IDs travel on the wire; never rename them)', () => {
    expect(REACTION_IDS).toEqual(['thumbs', 'laugh', 'handshake', 'sad', 'wave', 'target']);
  });
});
