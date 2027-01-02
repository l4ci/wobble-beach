import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, matchesGlob, relative, resolve } from 'node:path';

import ts from 'typescript';
import { SRC, sourceFiles } from '../../support/source-files';

const rel = (p: string) => relative(SRC, p).replaceAll('\\', '/');
const inDirs = (dirs: string[]) => dirs.flatMap(d => sourceFiles(join(SRC, d)));

/** Import statements and dynamic imports as { specifier, typeOnly } (single- and multi-line, side-effect imports, re-exports). */
function imports(text: string): { spec: string; typeOnly: boolean }[] {
  const out: { spec: string; typeOnly: boolean }[] = [];
  const re = /\b(import|export)\s+(type\s+)?(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/g;
  for (const m of text.matchAll(re)) out.push({ spec: m[3], typeOnly: !!m[2] });
  for (const m of text.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push({ spec: m[1], typeOnly: false }); // dynamic import('…')
  return out;
}
const stripComments = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const stripImports = (t: string) => t.replace(/^\s*import\s+type\b[^;]*;?/gm, '');

const PURE = ['config', 'data', 'sim', 'storage', 'tournament', 'profile'];
const BROWSER_FREE = [...PURE, 'game', 'i18n'];
const FORBIDDEN_DIRS = ['/render/', '/ui/', '/audio/', '/fx/', '/input/', '/app/'];
const LAYER = /\/(ui|game|render|audio|fx|input|app)(\/|$)/;
const layerOf = (spec: string) => { const m = LAYER.exec(spec); return m ? `/${m[1]}/` : null; };
const BROWSER_API = /\b(document|window|localStorage|Math\.random|new Date|setTimeout|navigator|matchMedia|addEventListener|Date\.now|requestAnimationFrame|CanvasRenderingContext2D)\b/;

/** The two designated adapters: the one Math.random source and the one localStorage binding. */
const API_ADAPTERS = new Set(['sim/rng.ts', 'storage/local-storage-repository.ts']);
/** No runtime exceptions: the host injects effect construction. */
const RUNTIME_ALLOWED: Record<string, string[]> = {};
/** Exact exceptions: type-only imports erased at build time. Nothing at runtime. */
const TYPE_ONLY_ALLOWED: Record<string, string[]> = {};

/**
 * Results of these can differ by 1 ulp between engines (see docs/architecture.md), which desyncs a lockstep match.
 * A text match: destructuring (`const { sin } = Math`) and aliasing (`const m = Math`) are out of scope.
 */
const ENGINE_DEPENDENT_MATH = /\bMath(?:\.|\[\s*['"`])(?:a?(?:sin|cos|tan)h?|atan2|hypot|pow|exp|expm1|log|log2|log10|log1p|cbrt)\b(?:['"`]\s*\])?/g;
/** sim/math.ts builds on what IEEE 754 or ECMAScript define exactly. */
const EXACT_MATH = new Set(['Math.sqrt', 'Math.floor', 'Math.abs', 'Math.imul']);

describe('sim math is engine-independent', () => {
  it('finds a forbidden call in code but not in a comment', () => {
    expect(stripComments('// Math.sin(1)\nconst a = Math.hypot(1, 2);').match(ENGINE_DEPENDENT_MATH)).toEqual(['Math.hypot']);
  });
  it('finds every engine-dependent name, also in bracket access, and leaves exact operations alone', () => {
    for (const name of ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh', 'hypot', 'pow', 'exp', 'expm1', 'log', 'log2', 'log10', 'log1p', 'cbrt']) {
      expect(`Math.${name}(1)`.match(ENGINE_DEPENDENT_MATH), name).toEqual([`Math.${name}`]);
      expect(`Math['${name}'](1)`.match(ENGINE_DEPENDENT_MATH), name).toEqual([`Math['${name}']`]);
    }
    expect('Math.sqrt(1) + Math.floor(1) + Math.abs(1) + Math.imul(1, 1) + Math.min(1, 2)'.match(ENGINE_DEPENDENT_MATH)).toBeNull();
  });
  it('sim/math.ts is the only sim file allowed its own math, and it uses only exact operations', () => {
    const used = stripComments(readFileSync(join(SRC, 'sim/math.ts'), 'utf8')).match(/\bMath(?:\.\w+|\[[^\]]*\])/g) ?? [];
    expect(used.filter(u => !EXACT_MATH.has(u))).toEqual([]);
  });
  for (const file of sourceFiles(join(SRC, 'sim')).filter(f => rel(f) !== 'sim/math.ts')) {
    it(`${rel(file)} calls no engine-dependent Math function`, () => {
      const hits = stripComments(readFileSync(file, 'utf8')).match(ENGINE_DEPENDENT_MATH) ?? [];
      expect(hits.map(h => `src/${rel(file)}: ${h} forbidden`)).toEqual([]);
    });
  }
});

describe('import direction', () => {
  it('scans files in every layer', () => {
    for (const d of [...BROWSER_FREE, 'ui', 'render', 'fx', 'audio', 'input', 'app']) expect(sourceFiles(join(SRC, d)).length, d).toBeGreaterThan(0);
  });
  for (const file of inDirs(BROWSER_FREE)) {
    const r = rel(file);
    const text = readFileSync(file, 'utf8');
    it(`${r} has no runtime import of render/ui/audio/fx/input/app`, () => {
      for (const { spec, typeOnly } of imports(text)) {
        const dir = layerOf(spec);
        if (dir && FORBIDDEN_DIRS.includes(dir)) {
          expect((typeOnly && (TYPE_ONLY_ALLOWED[r] ?? []).includes(dir)) || (RUNTIME_ALLOWED[r] ?? []).includes(dir), `${r} imports ${spec}`).toBe(true);
        }
      }
    });
    it.skipIf(API_ADAPTERS.has(r))(`${r} touches no browser API`, () => {
      const body = stripImports(stripComments(text));
      const game = r.startsWith('game/');
      const allowLoop = r === 'game/loop.ts';
      const re = game && allowLoop ? new RegExp(BROWSER_API.source.replace('|requestAnimationFrame', ''), 'g') : BROWSER_API;
      expect(body.match(re)).toBeNull();
      if (game && !allowLoop) expect(body).not.toMatch(/\b(requestAnimationFrame|performance\.now)\b/);
    });
  }
  it('no layer imports app (only main.ts does)', () => {
    for (const f of inDirs([...BROWSER_FREE, 'ui', 'render', 'fx', 'audio', 'input'])) {
      for (const { spec } of imports(readFileSync(f, 'utf8'))) expect(layerOf(spec), rel(f)).not.toBe('/app/');
    }
  });
  it('pure layers (config, data, sim, storage, tournament, profile) never import game', () => {
    for (const f of inDirs(PURE)) for (const { spec } of imports(readFileSync(f, 'utf8'))) expect(layerOf(spec), rel(f)).not.toBe('/game/');
  });
  it('ui never imports game', () => {
    for (const f of sourceFiles(join(SRC, 'ui'))) for (const { spec } of imports(readFileSync(f, 'utf8'))) expect(layerOf(spec), rel(f)).not.toBe('/game/');
  });
  it('render, fx, audio, input never import ui or game', () => {
    for (const f of inDirs(['render', 'fx', 'audio', 'input'])) {
      for (const { spec } of imports(readFileSync(f, 'utf8'))) {
        expect(layerOf(spec), rel(f)).not.toBe('/ui/');
        expect(layerOf(spec), rel(f)).not.toBe('/game/');
      }
    }
  });
  it('render, fx, audio, input never import storage (domain types live in config/)', () => {
    for (const f of inDirs(['render', 'fx', 'audio', 'input'])) {
      for (const { spec } of imports(readFileSync(f, 'utf8'))) expect(/(^|\/)storage(\/|$)/.test(spec), `${rel(f)} imports ${spec}`).toBe(false);
    }
  });
  it('sim does not know the purist switch: no profile/ import, no `purist` (#81 AC-8)', () => {
    const simFiles = sourceFiles(join(SRC, 'sim'));
    expect(simFiles.length).toBeGreaterThan(0);
    for (const f of simFiles) {
      const text = readFileSync(f, 'utf8');
      for (const { spec } of imports(text)) expect(/(^|\/)profile(\/|$)/.test(spec), `${rel(f)} imports ${spec}`).toBe(false);
      expect(text, rel(f)).not.toMatch(/purist|visibleFeatures/i);
    }
  });
});

describe('game has no runtime import cycle', () => {
  /** Runtime import graph of one directory: edges to sibling modules, type-only imports left out. */
  const graph = (texts: Record<string, string>): Map<string, string[]> => new Map(Object.entries(texts).map(([f, text]) => [f,
    imports(text).filter(i => !i.typeOnly && i.spec.startsWith('./')).map(i => i.spec.slice(2).replace(/\.ts$/, '') + '.ts').filter(d => d in texts)]));
  /** One cycle as a path `a -> b -> a`, or null. */
  const findCycle = (g: Map<string, string[]>): string[] | null => {
    const state = new Map<string, 1 | 2>();
    const walk = (n: string, path: string[]): string[] | null => {
      if (state.get(n) === 2) return null;
      if (state.get(n) === 1) return [...path.slice(path.indexOf(n)), n];
      state.set(n, 1);
      for (const d of g.get(n) ?? []) { const c = walk(d, [...path, n]); if (c) return c; }
      state.set(n, 2);
      return null;
    };
    for (const n of g.keys()) { const c = walk(n, []); if (c) return c; }
    return null;
  };
  it('the check finds a cycle and ignores a type-only edge', () => {
    expect(findCycle(graph({ 'a.ts': "import { x } from './b';", 'b.ts': "import { y } from './a';" }))).toEqual(['a.ts', 'b.ts', 'a.ts']);
    expect(findCycle(graph({ 'a.ts': "import { x } from './b';", 'b.ts': "import type { Y } from './a';" }))).toBeNull();
  });
  it('src/game modules form no runtime cycle', () => {
    const texts = Object.fromEntries(sourceFiles(join(SRC, 'game')).map(f => [relative(join(SRC, 'game'), f).replaceAll('\\', '/'), readFileSync(f, 'utf8')]));
    expect(findCycle(graph(texts))).toBeNull();
  });
});

describe('layer order', () => {
  /**
   * The order that already holds: a layer imports only layers of a lower or equal rank. Equal ranks may import each other.
   * Read it bottom-up: i18n has no imports; the domain layers follow (config, sim, data, tournament, profile, storage);
   * net builds on sim and config; game builds on all of them; the UI side (audio, fx, render, input, ui) sits above game;
   * app wires everything and main.ts starts it. The rules above refine it: no pure layer or game imports the UI side,
   * and ui never imports game.
   */
  const RANK: Record<string, number> = {
    i18n: 0, styles: 0, config: 1, sim: 2, data: 3, tournament: 4, profile: 5, storage: 6, net: 7, game: 8,
    audio: 9, fx: 10, render: 11, input: 12, ui: 13, app: 14, 'main.ts': 15,
  };
  /** Exact upward imports, each with its reason. `type` means the import is erased at build time. */
  const UPWARD: Record<string, { to: string; kind: 'type' | 'runtime'; why: string }[]> = {
    'i18n/context/cosmetics.ts': [
      { to: 'data', kind: 'runtime', why: 'Tool/test-only translator context derives item slots from the canonical cosmetic catalogue; never imported by the game' },
    ],
  };
  const layerOfFile = (r: string) => r.split('/')[0];
  /** Upward imports of one file as `layer` entries, before the exception list is applied. */
  const upward = (file: string, text: string) => imports(text).flatMap(({ spec, typeOnly }) => {
    if (!spec.startsWith('.')) return [];
    const from = layerOfFile(rel(file));
    const to = layerOfFile(rel(join(file, '..', spec)));
    return to in RANK && RANK[to] > RANK[from] ? [{ to, kind: typeOnly ? 'type' : 'runtime' } as const] : [];
  });
  const allowed = (r: string, u: { to: string; kind: string }) => (UPWARD[r] ?? []).some(e => e.to === u.to && e.kind === u.kind);

  it('the rule sees what it must refuse', () => {
    expect(upward(join(SRC, 'sim/x.ts'), "import { a } from '../data/a';\nimport type { b } from '../game/b';\nimport { c } from '../config/c';")).toEqual([{ to: 'data', kind: 'runtime' }, { to: 'game', kind: 'type' }]);
    expect(upward(join(SRC, 'ui/x.ts'), "import { a } from '../sim/a';\nimport { b } from './b';\nimport { c } from 'vitest';")).toEqual([]);
    expect(upward(join(SRC, 'storage/x.ts'), "import { a } from '../net/a';")).toEqual([{ to: 'net', kind: 'runtime' }]);
  });
  it('ranks every directory under src', () => {
    const dirs = readdirSync(SRC).filter(n => statSync(join(SRC, n)).isDirectory());
    expect(dirs.filter(d => !(d in RANK)), 'unranked directories').toEqual([]);
  });
  it('no layer imports a layer of a higher rank, except the listed imports', () => {
    for (const f of sourceFiles(SRC)) {
      const r = rel(f);
      if (!(layerOfFile(r) in RANK)) continue;
      expect(upward(f, readFileSync(f, 'utf8')).filter(u => !allowed(r, u)).map(u => `${r} imports up into ${u.to} (${u.kind})`), r).toEqual([]);
    }
  });
  it('every listed exception is still used', () => {
    for (const [r, list] of Object.entries(UPWARD)) {
      const used = upward(join(SRC, r), readFileSync(join(SRC, r), 'utf8'));
      for (const e of list) expect(used.some(u => u.to === e.to && u.kind === e.kind), `${r} -> ${e.to} (${e.kind}) is no longer needed`).toBe(true);
    }
  });
});

describe('net layer', () => {
  const NET_ALLOWED = new Set(['net', 'sim', 'config', 'shared']);
  const NEVER_NET = ['ui', 'render', 'fx', 'audio', 'input'];
  /** The adapters that bind a browser transport, as `storage/local-storage-repository.ts` is for storage. */
  const NET_ADAPTERS = new Set(['net/channel-broadcast.ts', 'net/presence.ts', 'net/signaling.ts', 'net/tournament-room.ts', 'net/watch.ts', 'net/watch-socket.ts', 'net/webrtc.ts']);
  const NET_BROWSER_API = new RegExp(`${BROWSER_API.source}|\\b(BroadcastChannel|RTCPeerConnection|WebSocket|setInterval|performance|Date)\\b`);

  /** Top directory under src/ an import in `file` lands in; a package name stands for itself. */
  const layerIn = (file: string, spec: string) => {
    if (spec === '@wobble/shared' || spec.startsWith('@wobble/shared/')) return 'shared'; // the wire contract, through its package
    if (!spec.startsWith('.')) return spec;
    return rel(join(file, '..', spec)).split('/')[0];
  };
  const netViolations = (file: string, text: string) => imports(text).map(i => layerIn(file, i.spec)).filter(l => !NET_ALLOWED.has(l!));
  const importsNet = (file: string, text: string) => imports(text).some(i => layerIn(file, i.spec) === 'net');

  it('the rules see what they must refuse', () => {
    const inNet = join(SRC, 'net/x.ts');
    expect(netViolations(inNet, "import { a } from '../ui/a';\nimport type { b } from '../game/b';")).toEqual(['ui', 'game']);
    expect(netViolations(inNet, "import { a } from './a';\nimport { b } from '../sim/b';\nimport { c } from '../config/c';")).toEqual([]);
    expect(netViolations(inNet, "import type { a } from '@wobble/shared/protocol';\nimport { b } from '@wobble/shared';")).toEqual([]);
    expect(netViolations(inNet, "import type { a } from '../../packages/shared/src/protocol';")).toEqual(['..']);
    expect(netViolations(inNet, "import { a } from '../../packages/server/src/a';")).toEqual(['..']);
    expect(importsNet(join(SRC, 'ui/screens/x.ts'), "import { a } from '../../net/a';")).toBe(true);
    expect(importsNet(join(SRC, 'ui/screens/x.ts'), "import { a } from '../../sim/net';")).toBe(false);
  });
  it('scans the layer', () => expect(sourceFiles(join(SRC, 'net')).length).toBeGreaterThan(0));
  for (const file of sourceFiles(join(SRC, 'net'))) {
    const r = rel(file);
    const text = readFileSync(file, 'utf8');
    it(`${r} imports only sim and config`, () => expect(netViolations(file, text), r).toEqual([]));
    it.skipIf(NET_ADAPTERS.has(r))(`${r} touches no browser API or clock`, () => {
      expect(stripImports(stripComments(text)).match(NET_BROWSER_API)).toBeNull();
    });
    it(`${r} calls no engine-dependent Math function`, () => {
      expect(stripComments(text).match(ENGINE_DEPENDENT_MATH)).toBeNull();
    });
  }
  it('ui, render, fx, audio and input never import net', () => {
    for (const f of inDirs(NEVER_NET)) expect(importsNet(f, readFileSync(f, 'utf8')), rel(f)).toBe(false);
  });
  it('the layers net builds on, and the other pure ones, never import net', () => {
    for (const f of inDirs(PURE)) expect(importsNet(f, readFileSync(f, 'utf8')), rel(f)).toBe(false);
  });
});

describe('the client reaches packages by name', () => {
  /** Everything under src/ that imports a file in packages/ by relative path, whatever the depth. */
  const deepImports = (file: string, text: string) => imports(text).filter(i => i.spec.startsWith('.') && rel(join(file, '..', i.spec)).startsWith('../packages/')).map(i => i.spec);
  it('the rule sees what it must refuse', () => {
    const f = join(SRC, 'net/x.ts');
    expect(deepImports(f, "import { a } from '../../packages/shared/src/protocol/check';\nexport { b } from '../../packages/shared';")).toHaveLength(2);
    expect(deepImports(f, "import { a } from '@wobble/shared/protocol';\nimport { b } from './packages';")).toEqual([]);
  });
  it('no file under src imports from packages/ by a relative path', () => {
    for (const f of sourceFiles(SRC)) expect(deepImports(f, readFileSync(f, 'utf8')), rel(f)).toEqual([]);
  });
});

describe('packages stay self-contained', () => {
  const PACKAGES = join(process.cwd(), 'packages');
  const sources = readdirSync(PACKAGES).flatMap(p => {
    try { return sourceFiles(join(PACKAGES, p, 'src')); } catch { return []; }
  });
  it('finds package sources to scan', () => {
    expect(sources.length).toBeGreaterThan(0);
  });
  it('no file under packages/*/src imports from outside its package', () => {
    for (const f of sources) {
      const pkg = join(PACKAGES, relative(PACKAGES, f).split(/[\\/]/)[0]);
      for (const { spec } of imports(readFileSync(f, 'utf8'))) {
        if (!spec.startsWith('.')) continue;
        const target = join(f, '..', spec);
        expect(target.startsWith(pkg + '/'), `${relative(process.cwd(), f)} imports ${spec}`).toBe(true);
      }
    }
  });
});

/** The game and the catalog both reach the flag registry: flags ship in production since #1107. */
describe('game icon import graph', () => {
  /**
   * Follows literal relative TS imports/re-exports. Shared packages cannot import back into src;
   * the named virtual modules supply catalog scaffold/fonts/candidates, never icon implementations.
   * Resolves literal relative glob includes/excludes against the supplied source files. Computed imports
   * and other non-relative specifiers fail closed so dependencies cannot disappear. CSS is outside this TS graph.
   */
  interface FileEdges { globs: { include: string[]; exclude: string[] }[]; imports: { spec: string; typeOnly: boolean }[] }
  /** Parsing dominates the cost and the production and catalog graphs share most files, so each file is parsed once. */
  const edgeCache = new Map<string, FileEdges>();
  /** Computed imports that ask again for the file a caller names in a fixed import: that one gives the graph its edge. `other` is the branch beside it that runs it. */
  const REPEATED_IMPORTS = new Map([
    // WebKit keeps a failed import until the page loads again, so the loader's next try needs a new address (#3061).
    ['ui/late-code.ts', { other: ': module()', computed: '`${link.href}?again=${failures}`' }],
  ]);
  function edgesOf(file: string, source: string): FileEdges {
    const key = `${file}\0${source}`;
    const cached = edgeCache.get(key);
    if (cached) return cached;
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    // A regex comment stripper reads `/*.ts` in a glob string as a comment opener.
    const text = ts.createPrinter({ removeComments: true }).printFile(ast);
    const globs: FileEdges['globs'] = [];
    function globEdges(node: ts.Node): void {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
        && ['glob', 'globEager'].includes(node.expression.name.text) && node.expression.expression.getText(ast) === 'import.meta') {
        const argument = node.arguments[0];
        const patterns = argument && ts.isArrayLiteralExpression(argument) ? [...argument.elements] : argument ? [argument] : [];
        if (!patterns.length || patterns.some(pattern => !ts.isStringLiteral(pattern) || !/^!?\.\.?\//.test(pattern.text))) {
          throw new Error(`Unsupported graph import in ${file}: computed or non-relative glob`);
        }
        const values = patterns.map(pattern => (pattern as ts.StringLiteral).text);
        globs.push({
          include: values.filter(pattern => !pattern.startsWith('!')).map(pattern => resolve(dirname(file), pattern)),
          exclude: values.filter(pattern => pattern.startsWith('!')).map(pattern => resolve(dirname(file), pattern.slice(1))),
        });
      }
      ts.forEachChild(node, globEdges);
    }
    globEdges(ast);
    for (const match of text.matchAll(/\bimport\s*\(([^)]*)\)/g)) {
      const repeated = REPEATED_IMPORTS.get(rel(file));
      if (repeated && match[1].trim() === repeated.computed && text.includes(repeated.other)) continue;
      if (!/^\s*['"][^'"]+['"]\s*$/.test(match[1])) {
        throw new Error(`Unsupported graph import in ${file}: computed dynamic import`);
      }
    }
    const edges = { globs, imports: imports(text) };
    edgeCache.set(key, edges);
    return edges;
  }
  function reachable(entry: string, sources: Map<string, string>): Set<string> {
    const visited = new Set<string>();
    function visit(file: string): void {
      if (visited.has(file)) return;
      visited.add(file);
      const edges = edgesOf(file, sources.get(file) ?? '');
      for (const { include, exclude } of edges.globs) {
        for (const path of sources.keys()) {
          if (include.some(pattern => matchesGlob(path, pattern)) && !exclude.some(pattern => matchesGlob(path, pattern))) visit(path);
        }
      }
      for (const { spec, typeOnly } of edges.imports) {
        if (typeOnly) continue;
        if (!spec.startsWith('.')) {
          if (/^@wobble\/shared(?:\/|$)/.test(spec) || /^virtual:ui-library-(?:fonts\.css|scaffold|candidates)$/.test(spec)) continue;
          throw new Error(`Unsupported graph import in ${file}: ${spec}`);
        }
        const target = resolve(dirname(file), spec);
        const resolved = [target, `${target}.ts`, join(target, 'index.ts')].find(path => sources.has(path));
        if (resolved) visit(resolved);
      }
    }
    visit(entry);
    return visited;
  }
  it('follows transitive re-exports and dynamic imports, skipping type-only edges', () => {
    const source = new Map([
      ['/src/main.ts', "import './bridge'; import type { T } from './types';"],
      ['/src/bridge.ts', "export { registry } from './flags'; import('./lazy');"],
      ['/src/flags.ts', ''], ['/src/lazy.ts', ''], ['/src/types.ts', ''],
    ]);
    expect([...reachable('/src/main.ts', source)].sort()).toEqual(['/src/bridge.ts', '/src/flags.ts', '/src/lazy.ts', '/src/main.ts']);
  });
  it('follows literal relative catalog globs and excludes declaration files', () => {
    const source = new Map([
      ['/tools/manifest.ts', "export const groups = import.meta.glob(['./cases/*.ts', '!./cases/*.decl.ts'], { eager: true });"],
      ['/tools/cases/icons.ts', "export { registry } from '../../src/flags';"],
      ['/tools/cases/icons.decl.ts', ''], ['/src/flags.ts', ''],
    ]);
    expect(() => reachable('/tools/manifest.ts', source)).not.toThrow();
    expect([...reachable('/tools/manifest.ts', source)].sort()).toEqual(['/src/flags.ts', '/tools/cases/icons.ts', '/tools/manifest.ts']);
  });
  it('rejects computed globs and local alias imports instead of silently dropping their edges', () => {
    for (const text of [
      "const modules = import.meta.glob(pattern);",
      "const modules = import.meta.globEager(['./*.ts', other]);",
      "const modules = import.meta.glob('@/render/*.ts');",
      "import { registry } from '@/render/icons/flag-registry';",
      "import('/src/render/icons/flag-registry.ts');",
      "import(flagModule);",
    ]) expect(() => reachable('/src/main.ts', new Map([['/src/main.ts', text]]))).toThrow(/Unsupported graph import/);
  });
  it('allows a repeated import only in the loader, beside the call of the fixed import it repeats', () => {
    const file = join(SRC, 'ui/late-code.ts'), again = 'link ? import(`${link.href}?again=${failures}`)';
    const graph = (text: string, at = file) => reachable(at, new Map([[at, text]]));
    expect(graph(`${again} : module();`).size).toBe(1);
    expect(() => graph(`${again};`)).toThrow(/computed dynamic import/);
    expect(() => graph('import(other); x ? y : module();')).toThrow(/computed dynamic import/);
    expect(() => graph(`${again} : module();`, join(SRC, 'ui/components/weekend-bonus.ts'))).toThrow(/computed dynamic import/);
  });
  it('reaches the flag registry from main.ts (flags are in production since #1107) ', () => {
    const source = new Map(sourceFiles(SRC).map(file => [file, readFileSync(file, 'utf8')]));
    const graph = reachable(join(SRC, 'main.ts'), source);
    expect(graph.size).toBeGreaterThan(100);
    const catalogRoot = join(process.cwd(), 'tools/ui-library');
    const catalogFiles = [...sourceFiles(catalogRoot), ...sourceFiles(join(process.cwd(), 'tests/support'))];
    const catalogSource = new Map([...source, ...catalogFiles.map(file => [file, readFileSync(file, 'utf8')] as const)]);
    const catalogGraph = reachable(join(catalogRoot, 'frame.ts'), catalogSource);
    const flagRegistry = join(SRC, 'render/icons/flag-registry.ts');
    expect(source.has(flagRegistry), 'Flag registry must exist').toBe(true);
    expect(catalogGraph.has(flagRegistry), 'Catalog must reach the flag registry').toBe(true);
    expect(graph.has(join(SRC, 'render/icons/flag-registry.ts')), 'Production must reach the flag registry').toBe(true);
  }, 30_000);
});
