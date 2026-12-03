import { INTERACTION_CONTROLS, decl } from './interaction.decl';
import { controls } from './controls';
import { screens } from './screens';
import { profileCases } from './profile';
import { menu } from './menu';
import { chrome } from './chrome';
import type { LibraryCase } from '../types';
export { order } from './interaction.decl';

const sources = [...controls, ...screens, ...profileCases, ...menu, ...chrome];
export const catalogCases: LibraryCase[] = INTERACTION_CONTROLS.map(([name, sourceId, selector]) => {
  const source = sources.find(item => item.id === sourceId);
  if (!source) throw new Error(`Missing interaction source ${sourceId}`);
  return {
    ...source, ...decl(`interaction-${name}`), group: 'Screens', presentation: 'composition',
    title: `Interaction · ${name} · rest / hover / press`,
    description: 'The canonical source fixture in its production context. Compare rest, mouse-only light tint and held press. The hover and pressed helper classes share the real pseudo-class rules; native pointer parity is checked in hover-feedback.spec.ts. Selected and semantic fills retain their colour.',
    viewports: Object.fromEntries(['rest', 'hover', 'press'].map(state => [state, { width: 1280, height: 800 }])),
    expectations: ['rest', 'hover', 'press'].map(state => ({
      state, selector: '[data-interaction-control]',
      act: () => {
        const control = document.querySelector<HTMLElement>('[data-interaction-control]')!;
        if (name === 'help') control.dispatchEvent(new MouseEvent(state === 'hover' ? 'mouseenter' : 'mouseleave'));
        control.classList.toggle('hover', state === 'hover');
        control.classList.toggle('pressed', state === 'press');
      },
    })),
    async mount(fixture) {
      await source.mount(fixture);
      if (name === 'item-button') await source.expectations?.find(item => item.state === 'affordable')?.act?.();
      const control = document.querySelector<HTMLElement>(selector);
      if (!control) throw new Error(`Missing ${sourceId} control ${selector}`);
      control.dataset.interactionControl = name;
    },
  };
});
