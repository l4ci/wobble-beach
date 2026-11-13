import { createFxState } from '../../../src/fx/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createReactionController } from '../../../src/app/reaction-controller';
import { createAppState } from '../../../src/game/state';
import { cancelReaction, newReactionIntent, openReaction, releaseReaction } from '../../../src/input/types';
import { seededRng } from '../../../src/sim/rng';
import type { WheelView } from '../../../src/ui/components/reaction-wheel';

afterEach(() => vi.unstubAllGlobals());

function rig(touchSide = -1) {
  const sent = vi.fn();
  const win = new Map<string, (e: unknown) => void>();
  vi.stubGlobal('addEventListener', (n: string, cb: (e: unknown) => void) => win.set(n, cb));
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.mode = 'bot'; app.session.match.phase = 'play';
  const intents: [ReturnType<typeof newReactionIntent>, ReturnType<typeof newReactionIntent>] = [newReactionIntent(), newReactionIntent()];
  const views: WheelView[][] = [[], []];
  const wheels = [0, 1].map(i => ({ el: {} as HTMLElement, render: (v: WheelView) => { views[i].push(v); } })) as never;
  let click = () => {};
  const button = { hidden: true, addEventListener: (_: string, cb: () => void) => { click = cb; } } as unknown as HTMLElement;
  let now = 0;
  const c = createReactionController({ app, intents, wheels, button, touchSide: () => touchSide, anchor: () => ({ x: 10, y: 20 }), now: () => now, onSent: sent });
  return { sent, app, intents, views, button, c, click: () => click(), pointerdown: (target: unknown) => win.get('pointerdown')!({ target }), at: (ms: number) => { now = ms; } };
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
