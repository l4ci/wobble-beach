/** Only scale the outside of the frame. Layout and media queries inside retain the requested CSS viewport. */
export function wrapFrame(frame: HTMLIFrameElement): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'frame-wrap';
  wrap.append(frame);
  return wrap;
}

export function mountPreviewSizing(preview: HTMLElement, fit: HTMLInputElement): () => void {
  function resize(): void {
    const cells = preview.classList.contains('cells');
    const available = preview.clientWidth - (cells ? 2 * parseFloat(getComputedStyle(preview).paddingLeft) + 2 : 0);
    for (const frame of preview.querySelectorAll('iframe')) {
      if (frame.hasAttribute('data-fluid') && available > 0) {
        frame.width = String(available);
        frame.height = String(Math.max(380, innerHeight - preview.offsetTop - 16));
      }
      const width = Number(frame.width);
      const scale = fit.checked && available > 0 ? Math.min(1, available / width) : 1;
      const wrap = frame.parentElement!;
      wrap.style.width = `${width * scale}px`;
      wrap.style.height = `${Number(frame.height) * scale}px`;
      frame.style.transform = scale === 1 ? '' : `scale(${scale})`;
    }
  }

  window.addEventListener('resize', resize);
  // A new scale also changes the height of the observed preview. Apply it outside the resize notification.
  new ResizeObserver(() => requestAnimationFrame(resize)).observe(preview);
  fit.addEventListener('change', resize);
  return resize;
}
