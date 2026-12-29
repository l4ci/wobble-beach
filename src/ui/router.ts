// Screen registry: knows which panels exist, which one is visible (registration order = precedence)
// and its primary focus target. Pure: it only touches the `hidden` property of whatever it is handed, so
// panels (hidden attribute) and #tour (CSS class) are both supported through an adapter.
import type { ScreenId } from '../config/screens';
export type ScreenGroup = 'menu' | 'overlay';

export interface ScreenDef {
  id: ScreenId;
  group: ScreenGroup;
  /** The screen this one stands on: it stays in view while this one shows. */
  over?: ScreenId;
  /** id of the element to focus first, or a resolver receiving the screen root. */
  primary?: string | ((root: HTMLElement) => HTMLElement | null);
  /**
   * The Back button of the visible inner view, for a screen whose Back changes with its view (onboarding, #2306): Escape and
   * pad B click it; `null` means the view has none and they do nothing. Screens without it use `backButton` (config/screens.ts).
   */
  back?: (root: HTMLElement) => HTMLElement | null;
}

export interface HiddenHost { hidden: boolean }

export class ScreenRouter {
  private readonly entries: { def: ScreenDef; host: HiddenHost }[] = [];

  /** Called in `show` after the visibility has switched (so before any following draw). */
  onShow?: (id: ScreenId) => void;

  /** Wraps every change of visibility; it must call `change` exactly once. The panel close transition reads the state before it (#1116). */
  transition?: (change: () => void) => void;

  private run(change: () => void): void { if (this.transition) this.transition(change); else change(); }

  register(def: ScreenDef, host: HiddenHost): void {
    this.entries.push({ def, host });
  }

  private find(id: ScreenId) {
    return this.entries.find(e => e.def.id === id);
  }

  /** Shows `id` (and the screen it stands on), hides every other screen of the same group. Other groups are untouched. */
  show(id: ScreenId): void {
    const target = this.find(id);
    if (!target) return;
    const below = target.def.over ? this.find(target.def.over) : undefined;
    this.run(() => {
      for (const e of this.entries) if (e !== target && e !== below && e.def.group === target.def.group) e.host.hidden = true;
      if (below) below.host.hidden = false;
      target.host.hidden = false;
      this.onShow?.(id);
    });
    for (const fn of this.shown) fn(id);
  }

  private readonly shown: Array<(id: ScreenId) => void> = [];
  /** A screen's own hook: called after every `show`, once the visibility has switched (the Play menu reads the player's place, #2588). */
  onShown(fn: (id: ScreenId) => void): void { this.shown.push(fn); }

  hide(id: ScreenId): void {
    const e = this.find(id);
    if (e) this.run(() => { e.host.hidden = true; });
  }

  hideAll(group?: ScreenGroup): void {
    this.run(() => { for (const e of this.entries) if (!group || e.def.group === group) e.host.hidden = true; });
  }

  isVisible(id: ScreenId): boolean {
    return this.find(id)?.host.hidden === false;
  }

  /** The screen on top: the first non-hidden one in registration order that no other visible screen stands on. */
  visible(): ScreenId | null {
    for (const { def, host } of this.entries) {
      if (!host.hidden && !this.entries.some(on => on.def.over === def.id && !on.host.hidden)) return def.id;
    }
    return null;
  }

  /** Whether the screen on top stands on `id`: showing `id` then only takes that one away, and it does not enter a second time. */
  standsUnder(id: ScreenId): boolean {
    const top = this.visible();
    return top !== null && this.find(top)?.def.over === id;
  }

  primaryOf(id: ScreenId): ScreenDef['primary'] | null {
    return this.find(id)?.def.primary ?? null;
  }

  backOf(id: ScreenId): ScreenDef['back'] | null {
    return this.find(id)?.def.back ?? null;
  }
}

/** The screens a Back returns to: the main menu, the play screen, the pause menu (#1664) and the online lobby (#1666). */
export type HomeScreenId = Extract<ScreenId, 'm-step1' | 'm-sub' | 'm-pause' | 'm-online'>;

/** The ribbon title of every home screen; a card sets its own while it is open. */
const HOME_TITLE = 'Wobble Beach';

/**
 * Where a card was opened from, and the home screen its Back lands on when no history entry is there to pop (#1666).
 * Stats, quests, leaderboard and online status share this one table: `direct` is an address typed or reloaded onto the card.
 */
export const ORIGIN_HOME = { menu: 'm-step1', pause: 'm-pause', play: 'm-sub', lobby: 'm-online', direct: 'm-online' } as const satisfies Record<string, HomeScreenId>;
export type CardOrigin = keyof typeof ORIGIN_HOME;

/** The one way back to a home screen: the order and the title rule live here, not in each Back handler. */
export interface HomeReturn {
  /** Restores the home title, shows `id`, renders it and plays the quick return. */
  to(id: HomeScreenId): void;
  /** Restores the home title alone: a card's leave(), or a return whose target renders and shows itself. */
  title(): void;
  /** Returns to the home screen of a card's origin (`ORIGIN_HOME`), as `to` does. */
  back(from: CardOrigin): void;
}

export interface HomeReturnDeps {
  router: Pick<ScreenRouter, 'show' | 'standsUnder'>;
  render(id: HomeScreenId): void;
  setTitle(text: string): void;
  /** The quick return animation (`replay(el, true)`); it must run right after the show. */
  replay(id: HomeScreenId): void;
}

export function createHomeReturn(d: HomeReturnDeps): HomeReturn {
  const title = (): void => d.setTitle(HOME_TITLE);
  // Title first: the panel close keeps the title seen while the card was open (#1116), and the target renders with the home ribbon.
  const to = (id: HomeScreenId): void => { const stood = d.router.standsUnder(id); title(); d.router.show(id); d.render(id); if (!stood) d.replay(id); };
  return { title, to, back: from => to(ORIGIN_HOME[from]) };
}
