export interface StripOption<T> { value: T; label: string }

/**
 * One choice of two or three options as a joined strip (#3074); more options use `dropdown`. The host is rebuilt on every
 * call. `labelledBy` names the group. The owner saves and redraws through `onPick`, which also runs for the chosen option
 * (the point sound plays its preview again).
 */
export function choiceStrip<const T>(el: HTMLElement, options: readonly StripOption<T>[], value: unknown, onPick: (v: T) => void, labelledBy: string): void {
  el.innerHTML = '';
  el.classList.add('strip');
  el.setAttribute('role', 'group'); el.setAttribute('aria-labelledby', labelledBy);
  for (const option of options) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'strip-opt'; b.textContent = option.label;
    b.setAttribute('aria-pressed', String(option.value === value));
    b.addEventListener('click', () => { onPick(option.value); });
    el.appendChild(b);
  }
}
