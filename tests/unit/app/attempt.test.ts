import { describe, expect, it } from 'vitest';
import { createAttempts } from '../../../src/app/online/attempt';

describe('Attempts', () => {
  it('only the newest attempt is current', () => {
    const attempts = createAttempts();
    const first = attempts.current();
    expect(first.isCurrent()).toBe(true);
    const second = attempts.supersede();
    expect(first.isCurrent()).toBe(false);
    expect(second.isCurrent()).toBe(true);
    expect(attempts.current()).toBe(second);
  });

  it('run executes while current and does nothing once superseded', () => {
    const attempts = createAttempts();
    const a = attempts.current();
    let calls = 0;
    expect(a.run(() => ++calls)).toBe(1);
    attempts.supersede();
    expect(a.run(() => ++calls)).toBeUndefined();
    expect(calls).toBe(1);
  });
});
