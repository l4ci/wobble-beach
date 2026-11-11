export function isAllowed(expr: string): boolean;
export function findViolations(byLicence: Record<string, { name: string; versions: string[] }[]>): string[];
