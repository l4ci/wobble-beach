/**
 * One channel for Back above the screen (#2221). A help tip, a label tooltip, a modal popup and a native dialog push a
 * layer when they open and remove it when they close. Back (Escape and the X through `menuBack`, gamepad B and Start
 * through the menu keyboard) closes the topmost layer first; only when no layer takes it does Back go on to the screen's
 * own step (ui/menu-nav.ts). The screen and card history stays with the router.
 */
export interface DismissLayer {
  /** Closes the layer and says whether that used up the Back: false when nothing the player sees was closed. */
  close(): boolean;
  /** Whether the player sees the layer now; absent = always. False for the label of an icon and for a panel left behind by a closed screen. */
  seen?(): boolean;
  /** At most one open layer per kind: pushing one closes the open one of the same kind first (one help tip per page). */
  kind?: string;
}

export interface DismissStack {
  /** Puts `layer` on top. The returned function takes it off again; calling it twice does nothing. */
  push(layer: DismissLayer): () => void;
  /** Back: closes layers from the top until one uses up the Back. False when none did, so Back goes on to the screen. */
  back(): boolean;
  /** How many layers the player sees. */
  readonly seen: number;
}

export function createDismissStack(): DismissStack {
  const layers: DismissLayer[] = [];
  return {
    get seen() { return layers.filter(layer => layer.seen?.() ?? true).length; },
    push(layer) {
      if (layer.kind) for (const open of layers.filter(other => other.kind === layer.kind)) { layers.splice(layers.indexOf(open), 1); open.close(); }
      layers.push(layer);
      return () => { const at = layers.indexOf(layer); if (at >= 0) layers.splice(at, 1); };
    },
    back() {
      for (let top = layers.pop(); top; top = layers.pop()) if (top.close()) return true;
      return false;
    },
  };
}

/** The page's one stack: every layer above the screen shares it, so Back always meets the topmost first. */
export const dismissStack: DismissStack = createDismissStack();
