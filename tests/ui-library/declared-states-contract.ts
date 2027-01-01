/**
 * Every case and state is declared once, in the case declarations (`tools/ui-library/cases/*.decl.ts`).
 * declared-states.spec.ts opens every declared case and requires every declared state to pass its frame-DOM
 * expectations, so a new case or state is verified without an edit here. declared-states.test.ts rejects a
 * stale or unexplained entry in the two lists below.
 */

/** Cases that mount one state per frame from `?state=`: each declared state is verified in its own frame. */
export const PER_STATE_CASES: readonly string[] = ['settings-zoom', 'settings-arrange'];

/** Cases the walk skips: id -> why, naming the spec that checks their states instead. */
export const UNWALKED_CASES: Readonly<Record<string, string>> = {
  'canvas-hud': 'Its states are canvas pixels with no DOM expectation; tests/ui-library/catalog.spec.ts reads the score, set diamonds and accessibility mirror.',
};
