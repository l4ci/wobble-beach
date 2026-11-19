import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KEEP_LIMIT, keepFolder, keepRoot, pruneKept } from '../../../scripts/gate-keep.mjs';

const dirs: string[] = [];
const scratch = () => { const d = mkdtempSync(join(tmpdir(), 'gate-keep-')); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

function output(root: string) {
  const out = join(root, 'engines-results/online-app-275');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'trace.zip'), 'zip');
  writeFileSync(join(out, 'error-context.md'), 'context');
  return join(root, 'engines-results');
}

describe('keepRoot', () => {
  it('takes GATE_KEEP_DIR, else a folder in the system temp dir', () => {
    expect(keepRoot({ GATE_KEEP_DIR: '/x/keep' })).toBe('/x/keep');
    expect(keepRoot({})).toBe(join(tmpdir(), 'wobble-gate-keep'));
  });
});

describe('keepFolder', () => {
  it('copies the output out of a tree that is then deleted', () => {
    const tree = scratch(), root = join(scratch(), 'keep');
    const kept = keepFolder({ src: output(tree), name: 'engines', root, now: new Date('2026-11-19T15:00:00.123Z') })!;
    expect(kept).toBe(join(root, 'engines-2026-11-19T15-00-00-123Z'));
    rmSync(tree, { recursive: true, force: true });
    expect(readFileSync(join(kept, 'online-app-275/trace.zip'), 'utf8')).toBe('zip');
    expect(readFileSync(join(kept, 'online-app-275/error-context.md'), 'utf8')).toBe('context');
  });

  it('keeps nothing when the run wrote no output folder', () => {
    const root = join(scratch(), 'keep');
    expect(keepFolder({ src: join(scratch(), 'missing'), name: 'engines', root })).toBeNull();
    expect(existsSync(root)).toBe(false);
  });

  it('copes with a broken link in the output and does not follow a link', () => {
    const tree = scratch(), root = join(scratch(), 'keep'), src = output(tree);
    symlinkSync(join(tree, 'gone'), join(src, 'broken'));
    const elsewhere = scratch(); writeFileSync(join(elsewhere, 'secret.txt'), 'outside');
    symlinkSync(elsewhere, join(src, 'outside'));
    const kept = keepFolder({ src, name: 'engines', root })!;
    expect(readFileSync(join(kept, 'online-app-275/trace.zip'), 'utf8')).toBe('zip');
    expect(readdirSync(kept).sort()).toEqual(['broken', 'online-app-275', 'outside']);
    expect(existsSync(join(kept, 'outside/secret.txt'))).toBe(true);   // a link stays a link: it reads through to its target, nothing was copied
    rmSync(elsewhere, { recursive: true, force: true });
    expect(existsSync(join(kept, 'outside/secret.txt'))).toBe(false);
  });

  it('keeps at most the newest KEEP_LIMIT folders', () => {
    const tree = scratch(), root = join(scratch(), 'keep'), src = output(tree);
    const start = new Date('2026-11-19T10:00:00Z');
    const made: string[] = [];
    for (let i = 0; i < KEEP_LIMIT + 3; i++) {
      const now = new Date(start.getTime() + i * 60_000);
      const kept = keepFolder({ src, name: i % 2 ? 'visual' : 'engines', root, now })!;
      utimesSync(kept, now, now);
      made.push(kept);
    }
    const left = readdirSync(root).map(n => join(root, n)).sort();
    expect(left).toHaveLength(KEEP_LIMIT);
    expect(left.sort()).toEqual(made.slice(3).sort());   // the three oldest are gone
  });
});

describe('pruneKept', () => {
  it('ignores files and links when counting folders', () => {
    const root = scratch();
    for (const n of ['a', 'b', 'c']) { mkdirSync(join(root, n)); utimesSync(join(root, n), new Date(1000 * (n.charCodeAt(0) - 96)), new Date(1000 * (n.charCodeAt(0) - 96))); }
    writeFileSync(join(root, 'note.txt'), 'x');
    symlinkSync(join(root, 'nowhere'), join(root, 'link'));
    pruneKept(root, 2);
    expect(readdirSync(root).sort()).toEqual(['b', 'c', 'link', 'note.txt']);
  });
});
