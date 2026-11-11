import { describe, expect, it } from 'vitest';
import { getCurrentSuite } from 'vitest/suite';

/**
 * Registers a shared contract as a describe block and adds a case that fails when the contract
 * registered no test cases. The wrapper files have no assertion of their own, so without this
 * a contract that registers nothing would pass.
 */
export function contractSuite(title: string, body: () => void): void {
  describe(title, () => {
    body();
    const registered = getCurrentSuite().tasks.length;
    it('registers contract cases', () => { expect(registered).toBeGreaterThan(0); });
  });
}
