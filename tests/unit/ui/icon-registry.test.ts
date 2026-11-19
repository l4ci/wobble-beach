import { expect, it } from 'vitest';

const modules = import.meta.glob('../../../src/render/icons/*-registry.ts', { eager: true }) as Record<string, { registry: Record<string, string> }>;

it('provides independent shared registries for every icon family', () => {
  expect(Object.keys(modules).map(path => path.split('/').at(-1)).sort()).toEqual([
    'achievement-registry.ts', 'cosmetic-registry.ts', 'device-registry.ts', 'flag-registry.ts',
    'mark-registry.ts', 'quest-registry.ts', 'reaction-registry.ts', 'rule-registry.ts', 'stat-registry.ts',
  ]);
});

const dom = import.meta.glob('../../../src/ui/components/icon.ts', { eager: true });
const canvas = import.meta.glob('../../../src/render/icons/canvas.ts', { eager: true });
it('offers both DOM and canvas adapters without reversing render-to-ui imports', () => {
  expect(Object.values(dom)[0]).toHaveProperty('icon');
  expect(Object.values(canvas)[0]).toHaveProperty('prepareCanvasIcon');
});

it('adds escaped text alternatives without changing decorative SVG markup', () => {
  const render = Reflect.get(Object.values(dom)[0] ?? {}, 'icon') as ((id: string, registry: object, options?: { label?: string; inheritStyle?: boolean }) => string) | undefined;
  expect(render).toBeTypeOf('function');
  if (!render) return;
  const svg = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M1 1h2"/></svg>';
  const registry = { 'device:gamepad': { svg } };
  expect(render('device:gamepad', registry, { inheritStyle: true })).toBe(svg);
  expect(render('device:gamepad', registry)).toContain('stroke-width="2.2"');
  const named = render('device:gamepad', registry, { label: 'A "pad" < & B' });
  expect(named).toContain('role="img"');
  expect(named).toContain('aria-label="A &quot;pad&quot; &lt; &amp; B"');
  expect(named).not.toContain('aria-hidden');
});

it('resolves inherited paint for standalone canvas images while retaining explicit SVG attributes', () => {
  const source = Reflect.get(Object.values(canvas)[0] ?? {}, 'canvasIconSource') as ((id: string, registry: object) => string) | undefined;
  expect(source).toBeTypeOf('function');
  if (!source) return;
  const svg = '<svg viewBox="0 0 24 24" stroke-width="5"><path class="qi-red" d="M1 1h2"/></svg>';
  const result = source('quest:matches', { 'quest:matches': { svg, paint: 'quest' } });
  expect(result).toContain('xmlns="http://www.w3.org/2000/svg"');
  expect(result.match(/stroke-width=/g)).toHaveLength(1);
  expect(result).toContain('stroke-width="5"');
  expect(result).toContain('fill="#e63946"');
  expect(result).not.toContain('qi-red');
});

it('keeps moved drawing registries inside UI-library discovery', async () => {
  const { SOURCE_ROOTS } = await import('../../../tools/ui-library/discover');
  expect(SOURCE_ROOTS).toContain('src/render/icons');
});

it('has exactly one definition object per id, with neither missing nor invented ids', () => {
  const idModules = import.meta.glob('../../../src/config/icon-ids.ts', { eager: true });
  const ids = Reflect.get(Object.values(idModules)[0] ?? {}, 'ICON_IDS') as string[] | undefined;
  expect(ids).toBeDefined();
  if (!ids) return;
  const definitions = new Map<string, Set<unknown>>();
  for (const { registry } of Object.values(modules)) {
    for (const [id, definition] of Object.entries(registry)) {
      const found = definitions.get(id) ?? new Set(); found.add(definition); definitions.set(id, found);
    }
  }
  expect(new Set(ids).size).toBe(ids.length);
  expect([...definitions.keys()].sort()).toEqual([...ids].sort());
  for (const [id, found] of definitions) expect(found.size, id).toBe(1);
  const registry = Object.assign({}, ...Object.values(modules).map(module => module.registry));
  const render = Reflect.get(Object.values(dom)[0] ?? {}, 'icon') as (id: string, registry: object) => string;
  const source = Reflect.get(Object.values(canvas)[0] ?? {}, 'canvasIconSource') as (id: string, registry: object) => string;
  for (const id of ids) {
    expect(render(id, registry), id).toMatch(/^<(svg|img) /);
    expect(source(id, registry), id).toContain('xmlns="http://www.w3.org/2000/svg"');
  }
});
