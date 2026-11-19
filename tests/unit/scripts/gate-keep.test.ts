import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { KEEP_LIMIT, KEEP_MARKER, KEEP_SUBDIR, keepBase, keepFolder, pruneKept, refusal } from '../../../scripts/gate-keep.mjs';

const dirs: string[] = [];
const scratch = () => { const d = mkdtempSync(join(tmpdir(), 'gate-keep-')); dirs.push(d); return d; };
afterEach(() => { vi.restoreAllMocks(); for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

function output(root: string, folder = 'engines-results') {
  const out = join(root, folder, 'online-app-275');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'trace.zip'), 'zip');
  writeFileSync(join(out, 'error-context.md'), 'context');
  return join(root, folder);
}
const stampOf = (i: number) => new Date(Date.UTC(2026, 10, 19, 10, i)).toISOString().replace(/[:.]/g, '-');
/** A folder as keepFolder leaves it. */
const kept = (root: string, name: string, marker = true) => {
  mkdirSync(join(root, name), { recursive: true });
  if (marker) writeFileSync(join(root, name, KEEP_MARKER), '');
};

describe('keepBase and refusal', () => {
  it('takes GATE_KEEP_DIR, else the system temp dir', () => {
    expect(keepBase({ GATE_KEEP_DIR: '/x/keep' })).toBe('/x/keep');
    expect(keepBase({})).toBe(tmpdir());
  });

  it('refuses the file system root, the home folder and the repository', () => {
    expect(refusal('/')).toMatch(/root/);
    expect(refusal(homedir())).toMatch(/home/);
    expect(refusal(resolve(import.meta.dirname, '../../..'))).toMatch(/repository/);
    expect(refusal(tmpdir())).toBeNull();
  });
});

describe('keepFolder', () => {
  it('copies the output into its own subfolder, with a marker, out of a tree that is then deleted', () => {
    const tree = scratch(), base = scratch();
    const dest = keepFolder({ srcs: [output(tree)], name: 'engines', base, now: new Date('2026-11-19T15:00:00.123Z') })!;
    expect(dest).toBe(join(base, KEEP_SUBDIR, 'engines-2026-11-19T15-00-00-123Z'));
    rmSync(tree, { recursive: true, force: true });
    expect(readFileSync(join(dest, 'online-app-275/trace.zip'), 'utf8')).toBe('zip');
    expect(readFileSync(join(dest, 'online-app-275/error-context.md'), 'utf8')).toBe('context');
    expect(existsSync(join(dest, KEEP_MARKER))).toBe(true);
    expect(readdirSync(base)).toEqual([KEEP_SUBDIR]);   // nothing else was written into the base
  });

  it('puts several output folders side by side', () => {
    const tree = scratch(), base = scratch();
    const dest = keepFolder({ srcs: [output(tree, 'one'), output(tree, 'two')], name: 'visual', base })!;
    expect(existsSync(join(dest, 'one/online-app-275/trace.zip'))).toBe(true);
    expect(existsSync(join(dest, 'two/online-app-275/trace.zip'))).toBe(true);
  });

  it('keeps nothing when the run wrote no output folder', () => {
    const base = scratch();
    expect(keepFolder({ srcs: [join(scratch(), 'missing')], name: 'engines', base })).toBeNull();
    expect(readdirSync(base)).toEqual([]);
  });

  it('refuses an unsafe base with a line and without throwing', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const tree = scratch();
    for (const base of ['/', homedir()]) expect(keepFolder({ srcs: [output(tree)], name: 'engines', base })).toBeNull();
    expect(log).toHaveBeenCalledTimes(2);
    expect(String(log.mock.calls[0]![0])).toMatch(/not allowed/);
  });

  it('rejects a name that is not a kept label', () => {
    expect(() => keepFolder({ srcs: [], name: 'whatever', base: scratch() })).toThrow(/unknown name/);
  });

  it('copes with a broken link in the output and does not follow a link', () => {
    const tree = scratch(), base = scratch(), src = output(tree), elsewhere = scratch();
    writeFileSync(join(elsewhere, 'secret.txt'), 'outside');
    symlinkSync(join(tree, 'gone'), join(src, 'broken'));
    symlinkSync(elsewhere, join(src, 'outside'));
    const dest = keepFolder({ srcs: [src], name: 'engines', base })!;
    expect(readdirSync(dest).sort()).toEqual([KEEP_MARKER, 'broken', 'online-app-275', 'outside']);
    rmSync(elsewhere, { recursive: true, force: true });
    expect(existsSync(join(dest, 'outside/secret.txt'))).toBe(false);   // a link stayed a link; nothing was copied through it
  });

  it('keeps at most the newest KEEP_LIMIT folders, whatever their mtime', () => {
    const tree = scratch(), base = scratch(), src = output(tree);
    const made: string[] = [];
    for (let i = 0; i < KEEP_LIMIT + 3; i++) made.push(keepFolder({ srcs: [src], name: i % 2 ? 'visual' : 'engines', base, now: new Date(Date.UTC(2026, 10, 19, 10, i)) })!);
    const left = readdirSync(join(base, KEEP_SUBDIR)).map(n => join(base, KEEP_SUBDIR, n)).sort();
    expect(left).toEqual(made.slice(3).sort());   // the three oldest by name stamp are gone
  });
});

describe('pruneKept', () => {
  it('deletes only marked, pattern-named folders beyond the newest ones', () => {
    const root = scratch();
    kept(root, `engines-${stampOf(1)}`); kept(root, `visual-${stampOf(2)}`); kept(root, `gate-logs-${stampOf(3)}`);
    // Everything below belongs to someone else and must survive:
    mkdirSync(join(root, 'a')); mkdirSync(join(root, 'photos')); writeFileSync(join(root, 'note.txt'), 'x');
    kept(root, `engines-${stampOf(0)}`, false);                                  // right name, no marker
    kept(root, 'engines-last-week');                                             // marker, wrong name
    kept(root, `other-${stampOf(0)}`);                                           // marker, wrong label
    const target = scratch(); writeFileSync(join(target, KEEP_MARKER), '');
    symlinkSync(target, join(root, `visual-${stampOf(0)}`));                    // a link named like a kept folder
    symlinkSync(join(root, 'nowhere'), join(root, `accounts-${stampOf(0)}`));   // a broken one
    pruneKept(root, 1);
    expect(readdirSync(root).sort()).toEqual([
      'a', `accounts-${stampOf(0)}`, `engines-${stampOf(0)}`, 'engines-last-week', `gate-logs-${stampOf(3)}`, 'note.txt', `other-${stampOf(0)}`, 'photos', `visual-${stampOf(0)}`,
    ].sort());
    expect(existsSync(join(target, KEEP_MARKER))).toBe(true);
  });

  it('orders by the timestamp in the name, not by mtime', () => {
    const root = scratch();
    kept(root, `engines-${stampOf(5)}`); kept(root, `engines-${stampOf(1)}`);   // the older stamp is created last, so it has the newer mtime
    pruneKept(root, 1);
    expect(readdirSync(root)).toEqual([`engines-${stampOf(5)}`]);
  });
});
