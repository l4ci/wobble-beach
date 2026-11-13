export function normalizeRangeNumber(raw: string, min: number, max: number, fallback: number): number {
  const value = raw.trim() === '' ? NaN : Number(raw);
  return Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : fallback;
}

/** Keep the slider and numeric entry together when their label wraps. */
export function mountRangeNumber(root: HTMLElement, options: {
  sliderId: string;
  labelId: string;
  min: number;
  max: number;
  fallback: number;
  onInput(value: number): void;
  onChange?(): void;
}): { render(value: number, label: string): void } {
  const label = document.createElement('label');
  label.className = 'rl'; label.id = options.labelId; label.htmlFor = options.sliderId;
  const controls = document.createElement('span');
  controls.className = 'range-number-controls';
  const slider = document.createElement('input');
  slider.type = 'range'; slider.id = options.sliderId;
  const number = document.createElement('input');
  number.type = 'number'; number.id = options.sliderId + '-number';
  for (const control of [slider, number]) {
    control.min = String(options.min); control.max = String(options.max); control.step = '1';
    control.setAttribute('aria-labelledby', label.id);
    const update = () => {
      const value = normalizeRangeNumber(control.value, options.min, options.max, options.fallback);
      slider.value = number.value = String(value);
      options.onInput(value);
    };
    control.addEventListener('input', update);
    control.addEventListener('change', () => { update(); options.onChange?.(); });
  }
  controls.append(slider, number);
  root.classList.add('row', 'range-number');
  root.replaceChildren(label, controls);
  return { render(value, text) {
    label.textContent = text;
    slider.value = number.value = String(value);
  } };
}
