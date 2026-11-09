interface Deps {
  resetInput(): void;
  releasePointerLock(): void;
  isTournament(): boolean;
  showTournamentUi(): void;
  /** Show the match-setup step (menu visible, menu button hidden, step 2 rendered). */
  showMatchSetup(): void;
}

/** Leaves the match for the input-assignment step: the tournament goes back to its bracket, every other mode to match setup. */
export function createShowInputAssignments(deps: Deps): () => void {
  return () => {
    deps.resetInput(); deps.releasePointerLock();
    if (deps.isTournament()) { deps.showTournamentUi(); return; }
    deps.showMatchSetup();
  };
}
