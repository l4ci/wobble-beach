/**
 * Account, admin, replay and online status domains: the exported unions in src/ui/contracts/account.ts (AccountView.status, deletionStatus,
 * AccountSaveView.status, AccountSaveCandidate.source, AdminView.status), src/config/online-view.ts (OnlineView.phase/pauseRemote,
 * OnlineConnPhase, OnlineFailure) and src/storage/replay-codec.ts (ReplayVerdict); t4-contract.test.ts requires every scanned member
 * of those domains to be mapped to a declared state. declared-states.spec.ts verifies every declared state from the case declarations.
 */
/** Exported domains whose every scanned member must be mapped (prefix of the candidate key after the file). */
export const STATUS_DOMAIN_PREFIXES = [
  'state:OnlineView.', 'state:OnlineConnPhase.', 'state:OnlineFailure.', 'state:AccountView.', 'state:AccountSaveCandidate.',
  'state:AccountSaveView.', 'state:KontoModel.', 'state:KontoAction.', 'state:AccountDeleteModel.', 'state:AdminView.', 'state:ReplayVerdict.', 'state:StatusModel.',
] as const;
