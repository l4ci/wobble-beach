import type { StateExpectation } from './types';

const IMPLICIT: Record<string, (el: Element) => string | undefined> = {
  button: () => 'button', a: el => (el.hasAttribute('href') ? 'link' : undefined), select: () => 'combobox', textarea: () => 'textbox',
  input: el => { const type = (el.getAttribute('type') ?? 'text').toLowerCase(); return type === 'range' ? 'slider' : type === 'checkbox' ? 'checkbox' : type === 'radio' ? 'radio' : ['button', 'submit', 'reset'].includes(type) ? 'button' : 'textbox'; },
  h1: () => 'heading', h2: () => 'heading', h3: () => 'heading', h4: () => 'heading',
};
const roleOf = (el: Element): string | undefined => el.getAttribute('role') ?? IMPLICIT[el.tagName.toLowerCase()]?.(el);

/** Reads the rendered DOM and returns one failure message per unmet expectation (empty = verified). */
export function verifyExpectations(root: ParentNode, expectations: readonly StateExpectation[]): string[] {
  const failures: string[] = [];
  for (const ex of expectations) {
    const el = root.querySelector(ex.selector);
    const doc = root instanceof Document ? root : (root as Node).ownerDocument;
    if (!el) { failures.push(`state "${ex.state}": nothing matches ${ex.selector}`); continue; }
    if (ex.role !== undefined && roleOf(el) !== ex.role) failures.push(`state "${ex.state}": role is ${roleOf(el) ?? 'none'}, expected ${ex.role}`);
    const wanted = typeof ex.text === 'function' ? ex.text() : ex.text;
    if (wanted !== undefined && !(el.textContent ?? '').includes(wanted)) failures.push(`state "${ex.state}": text "${(el.textContent ?? '').trim()}" lacks "${wanted}"`);
    const attribute = ex.attribute && [ex.attribute[0], typeof ex.attribute[1] === 'function' ? ex.attribute[1]() : ex.attribute[1]] as const;
    if (attribute && el.getAttribute(attribute[0]) !== attribute[1]) failures.push(`state "${ex.state}": attribute ${attribute[0]} is ${el.getAttribute(attribute[0])}, expected ${attribute[1]}`);
    if (ex.focused && ![...root.querySelectorAll(ex.selector)].some(node => node === doc?.activeElement)) failures.push(`state "${ex.state}": no element matching ${ex.selector} has focus`);
    if (ex.value !== undefined && (el as HTMLInputElement).value !== ex.value) failures.push(`state "${ex.state}": value is "${(el as HTMLInputElement).value}", expected "${ex.value}"`);
    if (ex.absent && root.querySelector(ex.absent)) failures.push(`state "${ex.state}": ${ex.absent} must be absent but is present`);
  }
  return failures;
}
