import { createFxState } from '../../../src/fx/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createReactionController } from '../../../src/app/reaction-controller';
import { createAppState } from '../../../src/game/state';
import { cancelReaction, newReactionIntent, openReaction, releaseReaction } from '../../../src/input/types';
import { seededRng } from '../../../src/sim/rng';
import type { WheelView } from '../../../src/ui/components/reaction-wheel';

afterEach(() => vi.unstubAllGlobals());

type Ev = { pointerId?: number; clientX?: number; clientY?: number; target?: unknown };
function rig(touchSide = -1, twoHumans = false) {
  const sent = vi.fn();
  const win = new Map<string, (e: unknown) => void>();
  vi.stubGlobal('addEventListener', (n: string, cb: (e: unknown) => void) => win.set(n, cb));
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.mode = '2p'; app.session.match.phase = 'play';   // no bot: reactions are off against one (#2161)
  const intents: [ReturnType<typeof newReactionIntent>, ReturnType<typeof newReactionIntent>] = [newReactionIntent(), newReactionIntent()];
  const views: WheelView[][] = [[], []];
  // The fake picker has one emoji per 50 px column left of x = 300, at any height.
  const slotAt = (x: number): number | null => x < 300 && x >= 0 ? Math.floor(x / 50) : null;
  const wheels = [0, 1].map(i => ({ el: {} as HTMLElement, render: (v: WheelView) => { views[i].push(v); }, slotAt })) as never;
  const on = new Map<string, (e: unknown) => void>();
  const rect = { left: 300, top: 600, right: 348, bottom: 648, width: 48, height: 48 };
  const cls = new Set<string>();
  const classList = { toggle: (c: string, force: boolean) => { if (force) cls.add(c); else cls.delete(c); return force; }, contains: (c: string) => cls.has(c) };
  const button = { hidden: true, classList, addEventListener: (n: string, cb: (e: unknown) => void) => on.set(n, cb), getBoundingClientRect: () => rect } as unknown as HTMLElement;
  let now = 0;
  const c = createReactionController({ app, intents, wheels, button, touchSide: () => touchSide, twoHumans: () => twoHumans, anchor: () => ({ x: 10, y: 20 }), now: () => now, onSent: sent });
  const opener = { closest: (s: string) => s.includes('#react-btn') ? {} : null };
  const fire = (n: string, e: Ev): void => { win.get(n)?.({ pointerId: 1, ...e }); if (e.target === opener) on.get(n)?.({ pointerId: 1, ...e }); };
  return {
    sent, app, intents, views, button, c,
    /** A tap on the opener: press and release on it, then the browser's click (detail 1). */
    click: () => { fire('pointerdown', { target: opener, clientX: 324, clientY: 624 }); fire('pointerup', { target: opener, clientX: 324, clientY: 624 }); on.get('click')?.({ detail: 1 }); },
    /** A click with no pointer press before it: keyboard or screen reader (detail 0). */
    key: () => on.get('click')?.({ detail: 0 }),
    cancel: () => fire('pointercancel', { target: opener }),
    press: () => fire('pointerdown', { target: opener, clientX: 324, clientY: 624 }),
    move: (x: number, y: number) => fire('pointermove', { target: opener, clientX: x, clientY: y }),
    release: (x: number, y: number) => fire('pointerup', { target: opener, clientX: x, clientY: y }),
    pointerdown: (target: unknown) => win.get('pointerdown')!({ target }), at: (ms: number) => { now = ms; },
  };
}

describe('reaction controller', () => {
  it('opens the wheel while held, shows the aimed slot and sends it on release', () => {
    const t = rig();
    openReaction(t.intents[0]); t.intents[0].aim = { x: 0, y: -1 };
    t.c.update();
    expect(t.views[0].at(-1)).toMatchObject({ open: true, slot: 0, waitMs: 0, x: 10, y: 20 });
    t.intents[0].held = false;
    t.c.update();
    expect(t.views[0].at(-1)).toMatchObject({ open: false });
    expect(t.app.session.reactions.bubble(0, 0)?.id).toBe('thumbs');
  });

  it('a press and release between two frames still sends', () => {
    const t = rig();
    openReaction(t.intents[0]); t.intents[0].aim = { x: 0.9, y: -0.5 };
    releaseReaction(t.intents[0]);
    t.c.update();
    expect(t.app.session.reactions.bubble(0, 0)?.id).toBe('laugh');
    t.c.update();
    expect(t.app.session.reactions.bubble(0, 0)?.id).toBe('laugh');   // consumed once, no repeat
  });

  it('release without an aimed slot, or after a cancel, sends nothing', () => {
    const t = rig();
    openReaction(t.intents[0]); t.c.update();
    t.intents[0].held = false; t.c.update();
    openReaction(t.intents[0]); t.intents[0].aim = { x: 0, y: 1 }; t.c.update();
    cancelReaction(t.intents[0]); t.c.update();
    expect(t.app.session.reactions.bubble(0, 0)).toBeNull();
  });

  it('shows the remaining wait while locked and refuses the send', () => {
    const t = rig();
    for (let i = 0; i < 3; i++) t.app.session.reactions.send(0, 'wave', 0);
    t.at(500);
    openReaction(t.intents[0]); t.intents[0].aim = { x: 0, y: -1 }; t.c.update();
    expect(t.views[0].at(-1)!.waitMs).toBe(1500);
    t.intents[0].held = false; t.c.update();
    expect(t.app.session.reactions.bubble(0, 500)?.id).toBe('wave');
  });

  it('closes without sending when the match is paused or over, and in purist mode', () => {
    const t = rig();
    openReaction(t.intents[0]); t.intents[0].aim = { x: 0, y: -1 }; t.c.update();
    t.app.session.match.phase = 'paused'; t.c.update();
    expect(t.views[0].at(-1)).toMatchObject({ open: false });
    expect(t.intents[0].held).toBe(false);
    t.app.session.match.phase = 'play'; t.app.session.purist = true;
    openReaction(t.intents[0]); t.c.update();
    expect(t.views[0].at(-1)).toMatchObject({ open: false });
    expect(t.app.session.reactions.bubble(0, 0)).toBeNull();
  });

  it('touch: the button shows only for a touch player and when allowed; tap, tap an emoji sends, tap outside cancels', () => {
    const none = rig(); none.c.update();
    expect(none.button.hidden).toBe(true);
    const t = rig(0);
    t.c.update();
    expect(t.button.hidden).toBe(false);
    t.click(); t.c.update();
    expect(t.views[0].at(-1)).toMatchObject({ open: true, touch: true });
    t.c.pick(0, 2); t.c.update();
    expect(t.app.session.reactions.bubble(0, 0)?.id).toBe('handshake');
    t.click(); t.c.update();
    t.pointerdown({ closest: () => null });   // outside
    t.c.update();
    expect(t.views[0].at(-1)).toMatchObject({ open: false });
    expect(t.app.session.reactions.bubble(0, 0)?.id).toBe('handshake');
    t.app.session.purist = true; t.c.update();
    expect(t.button.hidden).toBe(true);
  });

  it('touch: the picker opens around the opener the player touched, not at the blob (#1359)', () => {
    const t = rig(0);
    t.click(); t.c.update();
    expect(t.views[0].at(-1)).toMatchObject({ open: true, touch: true, x: 324, y: 624 });
  });

  it('touch: press the opener, slide onto an emoji and release sends it with the same thumb (#1359)', () => {
    const t = rig(0);
    t.press(); t.c.update();
    t.move(160, 500); t.c.update();
    expect(t.views[0].at(-1)).toMatchObject({ open: true, slot: 3 });
    t.move(400, 500); t.c.update();
    expect(t.views[0].at(-1)).toMatchObject({ open: true, slot: null });
    t.move(60, 500); t.release(60, 500); t.c.update();
    expect(t.views[0].at(-1)).toMatchObject({ open: false });
    expect(t.app.session.reactions.bubble(0, 0)?.id).toBe('laugh');
  });

  it('touch: a release on the opener keeps the picker open for a tap; a release off both cancels (#1359)', () => {
    const t = rig(0);
    t.press(); t.move(330, 630); t.release(330, 630); t.c.update();
    expect(t.views[0].at(-1)).toMatchObject({ open: true, touch: true });
    t.click(); t.c.update();   // a second tap on the opener closes it
    expect(t.views[0].at(-1)).toMatchObject({ open: false });
    t.press(); t.move(500, 100); t.release(500, 100); t.c.update();
    expect(t.views[0].at(-1)).toMatchObject({ open: false });
    expect(t.app.session.reactions.bubble(0, 0)).toBeNull();
  });

  it('touch: a click with no press (keyboard, screen reader) toggles, even after a press that was cancelled (#1359)', () => {
    const t = rig(0);
    t.key(); t.c.update();
    expect(t.views[0].at(-1)).toMatchObject({ open: true, touch: true });
    t.key(); t.c.update();
    expect(t.views[0].at(-1)).toMatchObject({ open: false });
    t.press(); t.cancel(); t.c.update();   // the press opened it; the cancel leaves no click behind
    expect(t.views[0].at(-1)).toMatchObject({ open: true });
    t.key(); t.c.update();
    expect(t.views[0].at(-1)).toMatchObject({ open: false });
  });

  it('touch: a pointercancel ends the slide without sending (#1359)', () => {
    const t = rig(0);
    t.press(); t.move(160, 500); t.c.update();
    expect(t.views[0].at(-1)).toMatchObject({ open: true, slot: 3 });
    t.cancel(); t.c.update();
    expect(t.views[0].at(-1)).toMatchObject({ open: true, slot: null });
    t.release(160, 500); t.c.update();   // a stray up after the cancel no longer belongs to the slide
    expect(t.views[0].at(-1)).toMatchObject({ open: true });
    expect(t.app.session.reactions.bubble(0, 0)).toBeNull();
  });

  it('touch: in the cooldown a slide released on an emoji does what a tap on it does: nothing, the wait stays (#1359)', () => {
    const t = rig(0);
    for (let i = 0; i < 3; i++) t.app.session.reactions.send(0, 'wave', 0);
    t.at(500);
    t.press(); t.move(160, 500); t.release(160, 500); t.c.update();
    expect(t.views[0].at(-1)).toMatchObject({ open: true, touch: true, slot: null, waitMs: 1500 });
    expect(t.app.session.reactions.bubble(0, 500)?.id).toBe('wave');
  });

  it('touch, one player: the picker is a grid at the opener; local two-player: the opener stays on the centre line and the picker opens around the own wobble (#1359)', () => {
    const one = rig(0);
    one.c.update(); one.click(); one.c.update();
    expect(one.button.classList.contains('two')).toBe(false);
    expect(one.views[0].at(-1)).toMatchObject({ open: true, touch: true, grid: true, x: 324, y: 624 });
    const two = rig(0, true);
    two.c.update(); two.click(); two.c.update();
    expect(two.button.classList.contains('two')).toBe(true);
    expect(two.views[0].at(-1)).toMatchObject({ open: true, touch: true, grid: false, x: 10, y: 20 });
  });

  it('reports each accepted send once and nothing for a cooldown-blocked one (#938)', () => {
    const t = rig();
    const send = (): void => { openReaction(t.intents[0]); t.intents[0].aim = { x: 0, y: -1 }; releaseReaction(t.intents[0]); t.c.update(); };
    send();
    expect(t.sent).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 2; i++) t.app.session.reactions.send(0, 'wave', 0);   // fill the window
    t.at(500);
    send();
    expect(t.sent).toHaveBeenCalledTimes(1);
  });
});
