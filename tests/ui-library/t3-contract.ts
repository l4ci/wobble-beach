/**
 * Registry cases are checked against the live registries so a new colour/item/ball/country/achievement cannot be omitted.
 * Every declared state of every case is verified by declared-states.spec.ts from the case declarations.
 */
/** Registry case id -> the live registry whose every member must be a declared state of that case. */
export const REGISTRY_CASES = ['registry-colors', 'registry-balls', 'registry-items', 'registry-sets', 'registry-career', 'registry-countries', 'registry-achievements', 'registry-devices'] as const;
