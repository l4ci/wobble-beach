import { t } from '../i18n';

/** Short names of keys and standard-mapping buttons for the editor and the hints (#838). Pure; only Space is localized. */

const ARROWS: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
const SYMBOLS: Record<string, string> = {
  Period: '.', Comma: ',', Slash: '/', Backslash: '\\', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']',
  Minus: '-', Equal: '=', Backquote: '`', Backspace: '⌫', Delete: 'Del', Insert: 'Ins', Home: 'Home', End: 'End', PageUp: 'PgUp', PageDown: 'PgDn',
  IntlBackslash: '<',
};
const NUMPAD: Record<string, string> = { NumpadAdd: '+', NumpadSubtract: '-', NumpadMultiply: '*', NumpadDivide: '/', NumpadDecimal: '.' };

/** Label of a `KeyboardEvent.code`: KeyW → W, Digit1 → 1, ArrowUp → ↑, Space → the localized word. */
export function keyLabel(code: string): string {
  if (code === 'Space') return t('menu.ctrl.space');
  if (ARROWS[code]) return ARROWS[code];
  if (SYMBOLS[code]) return SYMBOLS[code];
  const letter = /^Key([A-Z])$/.exec(code); if (letter) return letter[1];
  const digit = /^Digit(\d)$/.exec(code); if (digit) return digit[1];
  const pad = /^Numpad(\d)$/.exec(code); if (pad) return `Num ${pad[1]}`;
  if (NUMPAD[code]) return `Num ${NUMPAD[code]}`;
  return code;
}

const BUTTONS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'L3', 'R3', 'D-pad ↑', 'D-pad ↓', 'D-pad ←', 'D-pad →', 'Home'];

/** Label of a standard-mapping gamepad button index: 0 → A, 3 → Y, 12 to 15 → D-pad ↑↓←→. */
export function buttonLabel(index: number): string {
  return BUTTONS[index] ?? `Btn ${index}`;
}
