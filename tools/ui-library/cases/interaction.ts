import { decl, INTERACTION_CONTROLS } from './interaction.decl';
export { order } from './interaction.decl';
import { controls } from './controls';
import { menu } from './menu';
import { screens } from './screens';
import { profileCases } from './profile';
import { wardrobeCases } from './wardrobe';
import { chrome } from './chrome';
import type { LibraryCase } from '../types';

const owners = [...controls, ...menu, ...screens, ...profileCases, ...wardrobeCases, ...chrome];
export const catalogCases: LibraryCase[] = INTERACTION_CONTROLS.map(([name, ownerId, selector]) => {
  const owner = owners.find(item => item.id === ownerId)!;
  const target = `[data-interaction-control="${name}"]`;
  const also = name === 'help' ? '[role="tooltip"]' : undefined;
  const reset = (): HTMLElement => {
    const control = document.querySelector<HTMLElement>(target)!;
    control.classList.remove('hover', 'pressed');
    if (name === 'help') control.dispatchEvent(new MouseEvent('mouseleave'));
    return control;
  };
  return {
    ...owner, ...decl(`interaction-${name}`), atomLayout: 'per-state',
    viewports: owner.presentation === 'atom' ? undefined : Object.fromEntries(['rest', 'hover', 'pressed'].map(state => [state, { width: 1280, height: 800 }])),
    title: `Interaction · ${name} · rest / hover / pressed`,
    description: 'The owning production fixture, with shared CSS hover/pressed helpers for inspection. Help hover also runs the production mouseenter handler. Pointer capability and reduced motion come from the browser; native parity is checked by the interaction spec.',
    async mount(fixture) {
      await owner.mount(fixture);
      if (name === 'item-action') await owner.expectations?.find(item => item.state === 'cancel-label')?.act?.();
      // Owner selectors can match several specimens; isolate the inspected control in every atom state.
      document.querySelector<HTMLElement>(selector)!.dataset.interactionControl = name;
    },
    expectations: [
      { state: 'rest', selector: target, also, act: () => { reset(); } },
      { state: 'hover', selector: `${target}.hover`, also, act: () => {
        const control = reset(); control.classList.add('hover');
        if (name === 'help') control.dispatchEvent(new MouseEvent('mouseenter'));
      } },
      { state: 'pressed', selector: `${target}.pressed`, also, act: () => {
        const control = reset(); control.classList.add('hover', 'pressed');
        if (name === 'help') control.dispatchEvent(new MouseEvent('mouseenter'));
      } },
    ],
  };
});
