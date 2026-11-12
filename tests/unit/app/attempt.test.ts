import { describe, expect, it } from 'vitest';
import { createAttempts, type Attempt } from '../../../src/app/online/attempt';

interface Res { link: string | null; log: string[] }

function withState() {
  const released: Res[] = [];
  let seen: Attempt<Res> | null = null;
  const attempts = createAttempts<Res>({
    fresh: () => ({ link: null, log: [] }),
    release(r) { released.push({ ...r, log: [...r.log, `current:${String(seen?.isCurrent())}`] }); r.link = null; },
  });
  return { attempts, released, watch: (a: Attempt<Res>) => { seen = a; } };
}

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

  it('each attempt owns its own state, reachable only while current', () => {
    const { attempts } = withState();
    const a = attempts.current();
    expect(a.run(r => r)).toEqual({ link: null, log: [] });
    a.run(r => { r.link = 'A'; });
    expect(a.run(r => r.link)).toBe('A');
    const b = attempts.supersede();
    expect(b.run(r => r.link)).toBeNull();
    expect(a.run(r => { r.link = 'late'; return r.link; })).toBeUndefined();
    expect(b.run(r => r.link)).toBeNull();
  });

  it('supersede releases the old state once, after the old attempt stopped being current', () => {
    const { attempts, released, watch } = withState();
    const a = attempts.current();
    watch(a);
    expect(a.run(r => r)).toEqual({ link: null, log: [] });
    a.run(r => { r.link = 'A'; });
    attempts.supersede();
    expect(released).toEqual([{ link: 'A', log: ['current:false'] }]);
    attempts.supersede();
    expect(released).toHaveLength(2);
    expect(released[1]!.link).toBeNull();
  });

  it('release frees the resources of a current attempt and keeps it current; a superseded one cannot', () => {
    const { attempts, released, watch } = withState();
    const a = attempts.current();
    watch(a);
    expect(a.run(r => r)).toEqual({ link: null, log: [] });
    a.run(r => { r.link = 'A'; r.log.push('kept'); });
    a.release();
    expect(a.isCurrent()).toBe(true);
    expect(released).toEqual([{ link: 'A', log: ['kept', 'current:true'] }]);
    expect(a.run(r => r.link)).toBeNull();
    expect(a.run(r => r.log)).toEqual(['kept']);
    attempts.supersede();
    a.release();
    expect(released).toHaveLength(2);
  });
});
