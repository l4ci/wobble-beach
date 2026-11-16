// Screen registry: knows which panels exist, which one is visible (registration order = precedence)
// and its primary focus target. Pure: it only touches the `hidden` property of whatever it is handed, so
// panels (hidden attribute) and #tour (CSS class) are both supported through an adapter.
import type { ScreenId } from '../config/screens';
export type ScreenGroup = 'menu' | 'overlay';

export interface ScreenDef {
  id: ScreenId;
  group: ScreenGroup;
  /** id of the element to focus first, or a resolver receiving the screen root. */
  primary?: string | ((root: HTMLElement) => HTMLElement | null);
}

export interface HiddenHost { hidden: boolean }

export class ScreenRouter {
  private readonly entries: { def: ScreenDef; host: HiddenHost }[] = [];

  /** Wird in `show` aufgerufen, nachdem die Sichtbarkeit umgeschaltet ist (also vor jedem folgenden Draw). */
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

  /** Shows `id`, hides every other screen of the same group. Other groups are untouched. */
  show(id: ScreenId): void {
    const target = this.find(id);
    if (!target) return;
    this.run(() => {
      for (const e of this.entries) if (e !== target && e.def.group === target.def.group) e.host.hidden = true;
      target.host.hidden = false;
      this.onShow?.(id);
    });
  }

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

  /** First non-hidden screen in registration order. */
  visible(): ScreenId | null {
    for (const e of this.entries) if (!e.host.hidden) return e.def.id;
    return null;
  }

  primaryOf(id: ScreenId): ScreenDef['primary'] | null {
    return this.find(id)?.def.primary ?? null;
  }
}
