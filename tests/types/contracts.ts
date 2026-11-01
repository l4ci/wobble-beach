// Compile-only contracts, included by pnpm typecheck; these functions are never called.
import { expectTypeOf } from 'vitest';
import type { PlayerInput as InputPlayer } from '../../src/input/types';
import type { Control, PlayerInput as SimPlayer } from '../../src/sim/types';
import { controlFrom } from '../../src/sim/match';
import type { Gimmick } from '../../src/fx/gimmicks';
import { chips, type ChipOption } from '../../src/ui/components/chips';

expectTypeOf<InputPlayer>().toEqualTypeOf<SimPlayer>();
expectTypeOf(controlFrom).parameter(0).toEqualTypeOf<InputPlayer>();
expectTypeOf(controlFrom).returns.toEqualTypeOf<Control>();

export function gimmickTypes(g: Gimmick): void {
  if (g.type === 'rocket') {
    expectTypeOf(g.trail).toEqualTypeOf<{ x: number; y: number; t: number }[]>();
    // @ts-expect-error rockets have no sandcastle collapse timer
    g.fall;
  }
  if (g.type === 'castle') {
    expectTypeOf(g.fall).toEqualTypeOf<number>();
    // @ts-expect-error stationary castles have no velocity
    g.v;
  }
  // @ts-expect-error no open property index or any on gimmicks
  g.nonexistent;
}

export function chipTypes(el: HTMLElement): void {
  chips(el, [{ value: false, label: 'off' }, { value: true, label: 'on' }], false,
    v => { expectTypeOf(v).toEqualTypeOf<boolean>(); });
  chips(el, [{ value: 1, label: 'one' }, { value: 3, label: 'three' }], 1,
    v => { expectTypeOf(v).toEqualTypeOf<1 | 3>(); });
  const balls: ChipOption<number | 'random'>[] = [{ value: 'random', label: 'random' }, { value: 0, label: 'first' }];
  chips(el, balls, null, v => { expectTypeOf(v).toEqualTypeOf<number | 'random'>(); });
  const devices: ChipOption<'mouse' | 'touch'>[] = [{ value: 'mouse', label: 'mouse' }];
  chips(el, devices, undefined, v => {
    expectTypeOf(v).toEqualTypeOf<'mouse' | 'touch'>();
    // @ts-expect-error concrete picker values cannot be assigned to arbitrary numbers
    const numberValue: number = v;
  });
  // @ts-expect-error a numeric callback cannot consume a boolean option
  chips(el, [{ value: true, label: 'on' }], true, (v: number) => {});
}
