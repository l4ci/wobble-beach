/** In-game zoom-out (#1559) as the settings row and the zoom bar see it; the app maps it onto the session and the render view. */
export interface ViewZoomUi {
  /** Stored court size as a factor of Default (1 = Default). */
  stored(): number;
  /** Lowest factor the current window allows; 1 means there is no range. */
  floor(): number;
  /** Shows the court at this factor until `preview(null)`; stores nothing. */
  preview(zoom: number | null): void;
  /** Stores the factor (1 = Default) on this device. */
  save(zoom: number): void;
}
