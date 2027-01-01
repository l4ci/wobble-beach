/** The wobble on the home beach as a button (#3262). Loaded after the home is up, to keep the first load small. */
import '../../styles/screens/home-figure.css';

const PENCIL = '<span aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="M4 20l1-4L16 5l3 3L8 19zM14 7l3 3"/></svg></span>';

/** Sideways a tap beside the panel closes the wardrobe, and the figure's place is beside it: a quick second tap there is not one.
    The wardrobe listens on the document, so the window stops the event first. */
function guardSecondTap(): void {
  const stop = (p: Event): void => p.stopPropagation();
  window.addEventListener('pointerdown', stop, true);
  setTimeout(() => window.removeEventListener('pointerdown', stop, true), 500);
}

/** A tap on the figure itself also calls `roll`, a new Random colour (#577), which the wardrobe then shows;
    the pencil, Enter and the gamepad (a click without a pointer, `detail` 0) only open. */
export function mountHomeFigure(button: HTMLElement, open: () => void, roll: () => void): void {
  button.innerHTML = PENCIL;
  button.addEventListener('click', e => {
    const tapped = e.detail > 0 && !(e.target as Element).closest('span');
    if (tapped) roll();
    if (tapped && innerWidth > innerHeight) guardSecondTap();
    open();
  });
}
