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
  /** Fill share of the track, read by the slider's track rule in controls.css. */
  const paint = (): void => {
    const span = Number(slider.max) - Number(slider.min);
    slider.style.setProperty('--pct', `${span > 0 ? ((Number(slider.value) - Number(slider.min)) / span) * 100 : 0}%`);
  };
  for (const control of [slider, number]) {
    control.min = String(options.min); control.max = String(options.max); control.step = '1';
    control.setAttribute('aria-labelledby', label.id);
    let editing = false;
    const update = (commit: boolean) => {
      // Native number inputs retain partial text (for example "3.") outside .value.
      // Reassigning .value on input would discard that text and interrupt typing.
      if (!commit && (control.value.trim() === '' || !Number.isFinite(Number(control.value)))) return;
      const value = normalizeRangeNumber(control.value, options.min, options.max, options.fallback);
      slider.value = String(value); paint();
      if (commit) number.value = String(value);
      options.onInput(value);
    };
    const commit = () => { update(true); editing = false; options.onChange?.(); };
    control.addEventListener('input', () => { editing = true; update(control === slider); });
    control.addEventListener('change', commit);
    // Invalid partial text can blur without a native change event.
    if (control === number) control.addEventListener('blur', () => { if (editing) commit(); });
  }
  controls.append(slider, number);
  root.classList.add('row', 'range-number');
  root.replaceChildren(label, controls);
  return { render(value, text) {
    label.textContent = text;
    slider.value = number.value = String(value); paint();
  } };
}
