/**
 * Analog input is snapped to a fixed grid where the simulation consumes it (`input/sample.ts`).
 * The value the sim applies is then exactly the value a replay stores as a small integer.
 * Plain rounding and power-of-two scaling are exact in every engine.
 */
export const AXIS_STEPS = 1024;
/** dragX is a CSS-pixel position in view space; whole pixels are finer than the sim's 3 px dead zone. */
export const DRAG_STEP = 1;

/** `+ 0` turns -0 into 0, so a stored integer decodes to the identical float. */
export const axisUnits = (axis: number): number => Math.round(axis * AXIS_STEPS) + 0;
export const dragUnits = (dragX: number): number => Math.round(dragX / DRAG_STEP) + 0;
export const quantAxis = (axis: number): number => axisUnits(axis) / AXIS_STEPS;
export const quantDrag = (dragX: number): number => dragUnits(dragX) * DRAG_STEP;
