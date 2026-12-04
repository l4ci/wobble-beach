import { ACH } from '../../../src/data/achievements';
import { expect, expectTypeOf, it } from 'vitest';
import { ICON_IDS } from '../../../src/config/icon-ids';
import { icon } from '../../../src/ui/components/icon';
import { prepareCanvasIcon, canvasIconSource } from '../../../src/render/icons/canvas';
import { iconImageUrl } from '../../../src/render/icons/svg-source';
import { registry as achievement, GLYPH_OF } from '../../../src/render/icons/achievement-registry';
import { registry as cosmetic } from '../../../src/render/icons/cosmetic-registry';
import { registry as device } from '../../../src/render/icons/device-registry';
import { registry as flag } from '../../../src/render/icons/flag-registry';
import { registry as mark } from '../../../src/render/icons/mark-registry';
import { registry as quest } from '../../../src/render/icons/quest-registry';
import { registry as reaction } from '../../../src/render/icons/reaction-registry';
import { registry as rule } from '../../../src/render/icons/rule-registry';
import { registry as stat } from '../../../src/render/icons/stat-registry';

const registries = { achievement, cosmetic, device, flag, mark, quest, reaction, rule, stat };

it('includes every drawing registry in the typed inventory', () => {
  const modules = import.meta.glob('../../../src/render/icons/*-registry.ts');
  expect(Object.keys(modules).sort()).toEqual(
    Object.keys(registries).map(group => `../../../src/render/icons/${group}-registry.ts`).sort(),
  );
});

it('offers DOM and asynchronous canvas adapters', () => {
  expect(icon).toBeTypeOf('function');
  expect(prepareCanvasIcon).toBeTypeOf('function');
});

it('adds escaped text alternatives without changing decorative compatibility markup', () => {
  const svg = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M1 1h2"/></svg>';
  const registry = { 'device:gamepad': { svg } };
  expect(icon('device:gamepad', registry, { inheritStyle: true })).toBe(svg);
  expect(icon('device:gamepad', registry)).toContain('stroke-width="2.2"');
  const named = icon('device:gamepad', registry, { label: 'A "pad" < & B' });
  expect(named).toContain('role="img"');
  expect(named).toContain('aria-label="A &quot;pad&quot; &lt; &amp; B"');
  expect(named).not.toContain('aria-hidden');
});

it.each(['', ' ', '\t'])('treats an empty label %j as decorative for both SVG and flags', label => {
  for (const markup of [icon('device:gamepad', device, { label }), icon('flag:DE', flag, { label })]) {
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).not.toContain('role="img"');
    expect(markup).not.toContain('aria-label=');
  }
});

it('inherits DOM ink while resolving standalone canvas ink', () => {
  const markup = icon('device:gamepad', device);
  expect(markup).not.toContain('color="#1d2340"');
  expect(markup).toContain('stroke="currentColor"');
  expect(canvasIconSource('device:gamepad', device)).toContain('color="#1d2340"');
});

it('resolves canvas paint and retains explicit SVG attributes', () => {
  const svg = '<svg viewBox="0 0 24 24" stroke-width="5"><path class="qi-red" d="M1 1h2"/></svg>';
  const result = canvasIconSource('quest:matches', { 'quest:matches': { svg, paint: 'quest' } });
  expect(result).toContain('xmlns="http://www.w3.org/2000/svg"');
  expect(result.match(/stroke-width=/g)).toHaveLength(1);
  expect(result).toContain('stroke-width="5"');
  expect(result).toContain('fill="#e63946"');
  expect(result).not.toContain('qi-red');
});

it('keeps drawing registries inside UI-library discovery', async () => {
  const { SOURCE_ROOTS } = await import('../../../tools/ui-library/discover');
  expect(SOURCE_ROOTS).toContain('src/render/icons');
});

it('has exactly one definition object per id, with neither missing nor invented ids', () => {
  const definitions = new Map<string, Set<unknown>>();
  for (const registry of Object.values(registries)) {
    for (const [id, definition] of Object.entries(registry)) {
      const found = definitions.get(id) ?? new Set(); found.add(definition); definitions.set(id, found);
    }
  }
  expect(new Set(ICON_IDS).size).toBe(ICON_IDS.length);
  expect([...definitions.keys()].sort()).toEqual([...ICON_IDS].sort());
  for (const [id, found] of definitions) expect(found.size, id).toBe(1);
  const registry = Object.assign({}, ...Object.values(registries));
  for (const id of ICON_IDS) {
    expect(icon(id, registry), id).toMatch(/^<(svg|img) /);
    if (id.startsWith('flag:')) expect(iconImageUrl(id, registry), id).toMatch(/\/flags\/[a-z]{2}\.svg$/);
    else expect(canvasIconSource(id, registry), id).toContain('xmlns="http://www.w3.org/2000/svg"');
  }
});

it('preserves the device registry id union at the adapter boundary', () => {
  expect(Object.keys(device)).toEqual(['device:gamepad', 'device:mouse', 'device:keyboard', 'device:touch', 'device:tilt']);
  expectTypeOf(icon).not.toExtend<(id: 'rule:custom', registry: typeof device) => string>();
  expectTypeOf(canvasIconSource).not.toExtend<(id: 'flag:DE', registry: typeof device) => string>();
  type DeviceId = keyof typeof device;
  expectTypeOf(icon<DeviceId>).parameter(0).toEqualTypeOf<DeviceId>();
  expectTypeOf(canvasIconSource<DeviceId>).parameter(0).toEqualTypeOf<DeviceId>();
  expectTypeOf<'rule:custom'>().not.toExtend<Parameters<typeof icon<DeviceId>>[0]>();
  expectTypeOf<'flag:DE'>().not.toExtend<Parameters<typeof canvasIconSource<DeviceId>>[0]>();
});

it('unlock metadata resolves the same drawings as achievement rows', () => {
  for (const a of ACH) expect(a.ic, a.id).toBe(`achievement:${GLYPH_OF[a.id]}`);
});

it('links each flag as its own file instead of inlining its SVG in the first-load code (#1878)', () => {
  const markup = icon('flag:DE', flag, { label: 'Deutschland' });
  expect(markup).toMatch(/^<img src="[^"]*\/flags\/de\.svg" alt="Deutschland">$/);
  expect(markup).not.toContain('data:');
});
