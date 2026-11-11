import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC = join(process.cwd(), 'src');
const files = (dir: string): string[] => readdirSync(dir).flatMap(n => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
});
const rel = (p: string) => relative(SRC, p).replaceAll('\\', '/');
const inDirs = (dirs: string[]) => dirs.flatMap(d => files(join(SRC, d)));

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
/** Exact runtime exceptions (pure data modules): state.ts builds the decor state. */
const RUNTIME_ALLOWED: Record<string, string[]> = { 'game/state.ts': ['/fx/'] };
/** Exact exceptions: type-only imports erased at build time. Nothing at runtime. */
const TYPE_ONLY_ALLOWED: Record<string, string[]> = {};
/** Exact exceptions render → game: the Typen `FaceKind`/`HudState` gehören game/ (Zustand), der Renderer liest sie. Type-only. */
const RENDER_TYPE_ONLY_GAME: Record<string, string[]> = {
  'render/hud.ts': ['game/hud-state'],
  'render/draw.ts': ['game/faces'],
  'render/blob.ts': ['game/faces'],
  'render/skins/face.ts': ['game/faces'],
};

/**
 * Results of these can differ by 1 ulp between engines (spike engine-math-divergence), which desyncs a lockstep match.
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
  for (const file of files(join(SRC, 'sim')).filter(f => rel(f) !== 'sim/math.ts')) {
    it(`${rel(file)} calls no engine-dependent Math function`, () => {
      const hits = stripComments(readFileSync(file, 'utf8')).match(ENGINE_DEPENDENT_MATH) ?? [];
      expect(hits.map(h => `src/${rel(file)}: ${h} forbidden`)).toEqual([]);
    });
  }
});

describe('import direction', () => {
  it('scans files in every layer', () => {
    for (const d of [...BROWSER_FREE, 'ui', 'render', 'fx', 'audio', 'input', 'app']) expect(files(join(SRC, d)).length, d).toBeGreaterThan(0);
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
    for (const f of files(join(SRC, 'ui'))) for (const { spec } of imports(readFileSync(f, 'utf8'))) expect(layerOf(spec), rel(f)).not.toBe('/game/');
  });
  it('render, fx, audio, input never import ui; game only via the exact type-only exceptions', () => {
    for (const f of inDirs(['render', 'fx', 'audio', 'input'])) {
      for (const { spec, typeOnly } of imports(readFileSync(f, 'utf8'))) {
        expect(layerOf(spec), rel(f)).not.toBe('/ui/');
        if (layerOf(spec) === '/game/') {
          expect(typeOnly && (RENDER_TYPE_ONLY_GAME[rel(f)] ?? []).some(t => spec.endsWith('/' + t)), `${rel(f)} imports ${spec}`).toBe(true);
        }
      }
    }
  });
  it('render, fx, audio, input never import storage (domain types live in config/)', () => {
    for (const f of inDirs(['render', 'fx', 'audio', 'input'])) {
      for (const { spec } of imports(readFileSync(f, 'utf8'))) expect(/(^|\/)storage(\/|$)/.test(spec), `${rel(f)} imports ${spec}`).toBe(false);
    }
  });
  it('sim kennt den Puristen-Schalter nicht: kein profile/-Import, kein `purist` (#81 AC-8)', () => {
    const simFiles = files(join(SRC, 'sim'));
    expect(simFiles.length).toBeGreaterThan(0);
    for (const f of simFiles) {
      const text = readFileSync(f, 'utf8');
      for (const { spec } of imports(text)) expect(/(^|\/)profile(\/|$)/.test(spec), `${rel(f)} imports ${spec}`).toBe(false);
      expect(text, rel(f)).not.toMatch(/purist|visibleFeatures/i);
    }
  });
});

describe('net layer', () => {
  const NET_ALLOWED = new Set(['net', 'sim', 'config', 'shared']);
  const NEVER_NET = ['ui', 'render', 'fx', 'audio', 'input'];
  /** The adapters that bind a browser transport, as `storage/local-storage-repository.ts` is for storage. */
  const NET_ADAPTERS = new Set(['net/channel-broadcast.ts', 'net/signaling.ts', 'net/webrtc.ts']);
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
  it('scans the layer', () => expect(files(join(SRC, 'net')).length).toBeGreaterThan(0));
  for (const file of files(join(SRC, 'net'))) {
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
    for (const f of files(SRC)) expect(deepImports(f, readFileSync(f, 'utf8')), rel(f)).toEqual([]);
  });
});

describe('packages stay self-contained', () => {
  const PACKAGES = join(process.cwd(), 'packages');
  const sources = readdirSync(PACKAGES).flatMap(p => {
    try { return files(join(PACKAGES, p, 'src')); } catch { return []; }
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
