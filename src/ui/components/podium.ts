import type { SkinRef } from '../../config/types';
import { esc } from '../dom';
import { drawFigures } from './figure-canvases';

/** A placed player: the name and what the player's side showed in the matches. */
export interface PodiumPlayer { name: string; fill: string; skin: SkinRef }

const pod = (player: PodiumPlayer, i: number): string => `<div class="pod p${i + 1}">
  <div class="pod-stand"><canvas class="pod-figure" aria-hidden="true"></canvas><b class="place">${i + 1}.</b></div>
  <div class="pod-name">${esc(player.name)}</div></div>`;

/**
 * The tournament podium (#2817) in `root`: the players in order of their place, two or three of them, each wobble on its step.
 * Sizes, places and motion are CSS (tournament.css). An empty list clears the podium.
 */
export function createPodium(root: HTMLElement): (players: readonly PodiumPlayer[], colorEffects: boolean) => void {
  let sizes: ResizeObserver | null = null, shown = '';
  return (players, colorEffects) => {
    // A repaint with the same players (a gamepad connects, the language changes) keeps the figures and does not repeat the hops.
    const key = JSON.stringify([players, colorEffects]);
    if (key === shown) return;
    shown = key;
    sizes?.disconnect(); sizes = null;
    root.innerHTML = players.length ? `<div class="podium">${players.map(pod).join('')}</div>` : '';
    if (!players.length) return;
    // Third place stands on the right and looks to the middle, as the second does from the left.
    sizes = drawFigures([...root.querySelectorAll('canvas')], players.map(({ fill, skin }, i) => ({ skin, fill, face: i === 0 ? 'cheer' : 'neutral', side: i === 2 ? 1 : 0, colorEffects })));
  };
}
