import type { TouchLayout } from '../../config/touch-layout';

/** What the editor "Arrange controls" (#3247) needs from the game. */
export interface TouchEditorUi {
  view(): {
    /** The cross of arrows instead of stick and jump button. */
    cross: boolean;
    react: boolean;
  };
  load(): TouchLayout;
  /** False when it could not be stored on the device. */
  save(layout: TouchLayout): boolean;
}
