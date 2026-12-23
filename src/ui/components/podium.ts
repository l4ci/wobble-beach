import type { SkinRef } from '../../config/types';
import { drawResultWobble } from '../../render/skins/item-image';
import { loadSkinParts, skinPartsLoaded } from '../../render/skins/registry';
import { esc } from '../dom';

/** A placed player: the name and what the player's side showed in the matches. */
export interface PodiumPlayer { name: string; fill: string; skin: SkinRef }

const pod = (player: PodiumPlayer, i: number): string => `<div class="pod p${i + 1}">
  <div class="pod-stand"><canvas class="pod-figure" aria-hidden="true"></canvas><b class="place">${i + 1}.</b></div>
  <div class="pod-name">${esc(player.name)}</div></div>`;

/**
 * The tournament podium (#2817) in `root`: the players in order of their place, two or three of them, each wobble on its step.
 * Sizes, places and motion are CSS (tournament.css); a figure is drawn when its laid-out size is known and again when it changes.
 * An outfit whose parts are missing shows as the default look until they are there. An empty list clears the podium.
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
    const canvases = [...root.querySelectorAll('canvas')];
    const draw = (i: number): void => {
      const canvas = canvases[i], { fill, skin } = players[i], height = Math.round(canvas.offsetHeight * Math.min(2, window.devicePixelRatio || 1));
      if (!height) return;
      // Third place stands on the right and looks to the middle, as the second does from the left.
      drawResultWobble(canvas, { skin, fill, face: i === 0 ? 'cheer' : 'neutral', side: i === 2 ? 1 : 0, colorEffects }, height);
      if (skinPartsLoaded([skin])) canvas.dataset.ready = '';
      else loadSkinParts([skin]).then(() => draw(i), () => {});
    };
    sizes = new ResizeObserver(() => canvases.forEach((_canvas, i) => draw(i)));
    canvases.forEach(canvas => sizes!.observe(canvas));
  };
}
