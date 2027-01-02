import { visibleFeatures } from '../profile/features';
import { mountTouchEditor, type TouchEditorHandle } from '../ui/screens/touch-editor';
import type { Session } from '../game/state';
import { touchStore } from './touch-store';

/** The editor "Arrange controls" (#3247) with its view of the game; loads when the editor is first opened. */
export function touchEditorScreen(root: HTMLElement, S: Session): TouchEditorHandle {
  return mountTouchEditor(root, {
    touchEditor: {
      view: () => ({
        cross: S.touchJump === 'stick',
        react: visibleFeatures(S).reactions,
      }),
      load: () => touchStore.load(),
      save: layout => touchStore.save(layout),
    },
  });
}
