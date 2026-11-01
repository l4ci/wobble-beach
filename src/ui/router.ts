// Screen registry: knows which panels exist, which one is visible (registration order = precedence)
// and how to go back. Pure: it only touches the `hidden` property of whatever it is handed, so
// panels (hidden attribute) and #tour (CSS class) are both supported through an adapter.
export type ScreenGroup = 'menu' | 'card' | 'overlay';

export interface ScreenDef {
  id: string;
  group: ScreenGroup;
  back?: string | (() => string | null);
  /** id of the element to focus first, or a resolver receiving the screen root. */
  primary?: string | ((root: HTMLElement) => HTMLElement | null);
}

export interface HiddenHost { hidden: boolean }

export class ScreenRouter {
  private readonly entries: { def: ScreenDef; host: HiddenHost }[] = [];

  register(def: ScreenDef, host: HiddenHost): void {
    this.entries.push({ def, host });
  }

  private find(id: string) {
    return this.entries.find(e => e.def.id === id);
  }

  /** Shows `id`, hides every other screen of the same group. Other groups are untouched. */
  show(id: string): void {
    const target = this.find(id);
    if (!target) return;
    for (const e of this.entries) if (e !== target && e.def.group === target.def.group) e.host.hidden = true;
    target.host.hidden = false;
  }

  hide(id: string): void {
    const e = this.find(id);
    if (e) e.host.hidden = true;
  }

  hideAll(group?: ScreenGroup): void {
    for (const e of this.entries) if (!group || e.def.group === group) e.host.hidden = true;
  }

  /** First non-hidden screen in registration order. */
  visible(): string | null {
    for (const e of this.entries) if (!e.host.hidden) return e.def.id;
    return null;
  }

  backOf(id: string): string | null {
    const b = this.find(id)?.def.back;
    if (b === undefined) return null;
    return typeof b === 'function' ? b() : b;
  }

  primaryOf(id: string): ScreenDef['primary'] | null {
    return this.find(id)?.def.primary ?? null;
  }
}
