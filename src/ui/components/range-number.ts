/** A card row with a slider that shows its value (#3074): the volumes and the tilt sensitivity in Settings. */
export function mountRangeNumber(root: HTMLElement, options: {
  sliderId: string;
  labelId: string;
  min: number;
  max: number;
  onInput(value: number): void;
  onChange?(): void;
}): { render(value: number, label: string): void } {
  const label = document.createElement('label');
  label.className = 'rl'; label.id = options.labelId; label.htmlFor = options.sliderId;
  const controls = document.createElement('span');
  controls.className = 'range-number-controls';
  const slider = document.createElement('input');
  slider.type = 'range'; slider.id = options.sliderId;
  slider.min = String(options.min); slider.max = String(options.max); slider.step = '1';
  const shown = document.createElement('output');
  shown.className = 'range-value'; shown.htmlFor = options.sliderId;
  /** Fill share of the track, read by the slider's track rule in controls.css. */
  const paint = (): void => {
    const span = options.max - options.min;
    slider.style.setProperty('--pct', `${span > 0 ? ((Number(slider.value) - options.min) / span) * 100 : 0}%`);
    shown.textContent = slider.value;
  };
  slider.addEventListener('input', () => { paint(); options.onInput(Number(slider.value)); });
  slider.addEventListener('change', () => options.onChange?.());
  controls.append(slider, shown);
  root.classList.add('row', 'card-row', 'range-number');
  root.replaceChildren(label, controls);
  return { render(value, text) {
    label.textContent = text;
    slider.value = String(value); paint();
  } };
}
