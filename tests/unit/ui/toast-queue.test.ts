import { describe, expect, it } from 'vitest';
import { takeNext, type ToastMsg } from '../../../src/ui/components/toast';

const t = (title: string, show?: () => boolean): ToastMsg => ({ ic: '⭐', title, sub: '', show });

describe('takeNext', () => {
  it('verwirft Einträge, die beim Anzeigen nicht mehr sichtbar sein sollen', () => {
    let on = true;
    const q: ToastMsg[] = [t('a', () => on), 'plain', t('b', () => on), t('c')];
    on = false;   // Modus wird eingeschaltet, während die Toasts warten
    expect(takeNext(q)).toBe('plain');
    expect(takeNext(q)).toMatchObject({ title: 'c' });
    expect(takeNext(q)).toBeUndefined();
  });
});
