/**
 * Line icons for the game modes, drawn in the stroke of the dock icons (24 px grid, `currentColor`,
 * no fills). One module for the mode cards, the weekly event card, the quick play buttons and the UI library; quests follow.
 * Source: docs/design/2026-11-16-mode-icons-quest-help.html, section "Gewählt" (G1, G6).
 */
import type { ModeSceneId, SceneLook } from '../../render/mode-scenes';

export type ModeIconId = 'bot' | 'bots' | '2p' | 'tournament' | 'online' | 'ranked' | 'career' | 'weekly' | 'custom' | 'friend';

/** SVG inner markup per icon. `custom` is the Custom rules marker (mirrored wrench), not a mode. */
export const MODE_ICON_PATHS: Readonly<Record<ModeIconId, string>> = {
  bot: '<rect x="5" y="9" width="14" height="11" rx="3.5"/><path d="M12 9V5M12 4h.01M9.5 14h.01M14.5 14h.01M9.5 17h5"/>',
  bots: '<path d="M8 3l4 5 4-5"/><rect x="3" y="8" width="18" height="12" rx="3"/><path d="M8 20v1.5M16 20v1.5"/>',
  '2p': '<circle cx="8" cy="8" r="3.2"/><path d="M2.5 20v-1a5.5 5.5 0 0 1 11 0v1M16 5.2a3 3 0 0 1 0 5.6M18.5 14a5 5 0 0 1 3 4.5v1.5"/>',
  tournament: '<rect x="3" y="5" width="6" height="4" rx="1"/><rect x="3" y="15" width="6" height="4" rx="1"/><rect x="15" y="10" width="6" height="4" rx="1"/><path d="M9 7h3v10H9M12 12h3"/>',
  online: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
  // Ranked online play (#1888): a trophy, distinct from Quick-Match's globe.
  ranked: '<path d="M7 3h10v6a5 5 0 0 1-10 0V3ZM7 5H3v2a4 4 0 0 0 4 4M17 5h4v2a4 4 0 0 1-4 4M12 14v5M8 21h8M9 19h6"/>',
  // The career ladder (#1839): steps up to a flag, for the quick play button after a career match.
  career: '<path d="M3 20h18M4 20v-4h5v-4h5V8h6v12"/><path d="M17 8V3l3 1.5-3 1.5"/>',
  // Invite a friend (#2588): a person with a plus, the big button on the Online card.
  friend: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M19 5v6M16 8h6"/>',
  weekly: '<rect x="4" y="5" width="16" height="16" rx="3"/><path d="M8 3v4M16 3v4M4 10h16"/><path d="m12 12.5 1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.3-2.4 1.3.5-2.6-1.9-1.8 2.6-.4z"/>',
  custom: '<g transform="translate(24 0) scale(-1 1)"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></g>',
};

export const MODE_ICON_IDS = Object.keys(MODE_ICON_PATHS) as readonly ModeIconId[];

/** Decorative SVG (`aria-hidden`); the label next to it names the mode. Size comes from CSS (`.mode-icon`, 1em by default). */
export function modeIcon(id: ModeIconId, className = ''): string {
  return `<svg class="mode-icon${className ? ` ${className}` : ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${MODE_ICON_PATHS[id]}</svg>`;
}

/** Slash for "does not count here" (variant B1): red line with an edge in the surface colour, `--halo` (sand by default). */
const SLASH = '<svg class="mode-slash" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="mode-slash-edge" d="M3.5 20.5 20.5 3.5"/><path class="mode-slash-line" d="M3.5 20.5 20.5 3.5"/></svg>';

/** The icon with the red diagonal slash. Decorative like `modeIcon`: the text beside it says what is excluded. */
export function modeIconCrossed(id: ModeIconId, className = ''): string {
  return `<span class="mode-cross${className ? ` ${className}` : ''}" aria-hidden="true">${modeIcon(id)}${SLASH}</span>`;
}

/** The picture of a play tile (#2812): an empty canvas in the group's colour until `paintModeScenes` draws it. */
export function modeScene(id: ModeSceneId): string {
  return `<canvas class="mode-scene" data-scene="${id}" width="850" height="100" aria-hidden="true"></canvas>`;
}

/**
 * Draws the pictures under `root` that are not drawn yet; the career picture again when its opponent changed. The painter loads
 * with the first call, so call it when the tiles show. A picture whose load failed stays plain and is tried again by the next call.
 */
export function paintModeScenes(root: ParentNode, career: SceneLook | null): void {
  for (const canvas of root.querySelectorAll<HTMLCanvasElement>('.mode-scene')) {
    const id = canvas.getAttribute('data-scene') as ModeSceneId, look = id === 'career' ? career : undefined;
    if (look === null) continue;   // no career tile on show
    const drawn = `${id} ${look?.item ?? ''}`;
    if (canvas.dataset.drawn === drawn) continue;
    canvas.dataset.drawn = drawn;
    import('../../render/mode-scenes').then(m => m.drawModeScene(canvas, id, look))
      .then(() => { canvas.dataset.ready = ''; }, () => { if (canvas.dataset.drawn === drawn) delete canvas.dataset.drawn; });
  }
}
