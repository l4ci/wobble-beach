import body from 'virtual:ui-library-scaffold';

/** The Vite adapter reads the production index body; never maintain a second game shell. */
export function mountScaffold(): HTMLElement {
  document.body.innerHTML = body;
  // The boot loading screen covers the page until the game is ready; a catalog frame is never "booting".
  document.getElementById('boot-loading')?.remove();
  const card = document.getElementById('cardwrap');
  if (!card) throw new Error('Production index.html no longer provides #cardwrap');
  return card;
}

/** Factory examples use the same card topology as their production Settings owner. */
export function specimen(card: HTMLElement, title: string): HTMLElement {
  const heading = document.getElementById('m-title');
  if (heading) heading.textContent = title;
  const root = document.createElement('div');
  root.className = 'cv'; root.id = 'library-specimen';
  card.appendChild(root);
  return root;
}
