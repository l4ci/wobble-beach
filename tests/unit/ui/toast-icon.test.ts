import { describe, expect, it } from 'vitest';
import { toastIcon, type GainToast, type NoticeToast, type ToastMsg } from '../../../src/ui/components/toast';

/**
 * #1715 AC-6: a toast states its icon. A toast about a gain takes `gain` with the icon of the thing gained; the
 * notice marks (and the generic shopping and quest-check marks) do not type there. `pnpm typecheck` checks the
 * `@ts-expect-error` lines: each one fails the build once its line compiles.
 */
describe('toast icon lanes', () => {
  it('a gain toast takes only the icon of a thing: achievement, quest or cosmetic category', () => {
    const gains: GainToast[] = [
      { gain: 'achievement:medal', title: 'Achievement', sub: '' },
      { gain: 'quest:wins', title: 'Quest', sub: '' },
      { gain: 'cosmetic:cap', title: 'Bought', sub: 'Cap' },
      { gain: 'achievement:hat', title: 'Bought', sub: 'Set' },
    ];
    expect(gains.map(toastIcon)).toEqual(['achievement:medal', 'quest:wins', 'cosmetic:cap', 'achievement:hat']);
  });

  it('the generic marks are no gain icons', () => {
    // @ts-expect-error the info mark is the plain-notice default, never the icon of a gain
    const info: GainToast = { gain: 'mark:info', title: '', sub: '' };
    // @ts-expect-error a warning reports no gain
    const warning: GainToast = { gain: 'mark:warning', title: '', sub: '' };
    // @ts-expect-error the generic shopping mark is gone: a purchase shows its category icon
    const shopping: GainToast = { gain: 'mark:shopping', title: '', sub: '' };
    // @ts-expect-error the generic check mark is gone: a quest shows its own icon
    const check: GainToast = { gain: 'quest:check', title: '', sub: '' };
    expect([info, warning, shopping, check]).toHaveLength(4);
  });

  it('a notice takes a warning or info mark; a structured toast without a stated icon does not type', () => {
    const notice: NoticeToast = { notice: 'mark:warning', title: 'Not enough gold', sub: 'Cap' };
    // @ts-expect-error a notice cannot borrow the icon of a thing
    const borrowed: NoticeToast = { notice: 'achievement:medal', title: '', sub: '' };
    // @ts-expect-error every structured toast states its icon
    const bare: ToastMsg = { title: 'Gold', sub: '' };
    expect([toastIcon(notice), toastIcon('Saved')]).toEqual(['mark:warning', 'mark:info']);
    expect([borrowed, bare]).toHaveLength(2);
  });
});
