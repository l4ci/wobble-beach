import type { LibraryCase } from '../types';
import { decl } from './sounds.decl';
export { order } from './sounds.decl';

const sounds = decl('sounds');
export const catalogCases: LibraryCase[] = [{
  ...sounds, title: 'Sounds and music', group: 'Assets', owners: ['audio'],
  presentation: 'atom', atomLayout: 'single-sheet', fluidSize: true,
  description: 'Listen to game effects, menu sounds, rewards, scenery, rally sequences and the menu track.',
  capabilities: 'Play a sound to hear it. The checks verify the controls without starting playback.',
  sources: [
    { file: 'tools/ui-library/sound-catalog.ts', symbol: 'SOUNDS / SEQUENCES' },
    { file: 'src/audio/music.ts', symbol: 'createMusicPlayer' },
    { file: 'src/audio/context.ts', symbol: 'volumeGain' },
  ],
  expectations: sounds.states.map(state => ({
    state, selector: state === 'music' ? '#music-play' : state === 'mixer' ? '#volume' : `li[data-code="${state}"] button`,
  })),
  async mount() {
    // Serve only the shipped track as a lazy module. Fixture fetch and network requests stay disabled.
    const { mountSounds } = await import('../sounds');
    mountSounds(async () => {
      const { default: url } = await import('../../../src/audio/music/beach.mp3?inline');
      const data = atob(url.slice(url.indexOf(',') + 1));
      return Uint8Array.from(data, c => c.charCodeAt(0)).buffer;
    });
  },
}];
