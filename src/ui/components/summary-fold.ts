import '../../styles/components/fold.css';
import type { TextKey } from '../../i18n';
import { $ } from '../dom';
import { mountFold } from './fold';

export interface SummaryFold {
  /** Draws the card; `summary` stands under the title, open or closed. */
  render(summary: string): void;
  /** The next drawing starts closed again. */
  reset(): void;
  open(): boolean;
}

/** A fold (`fold.ts`, its markup from `foldHtml`) whose second line says what applies now, such as the rules of a match (#3257). */
export function mountSummaryFold(id: string, title: TextKey, onToggle?: () => void): SummaryFold {
  const fold = mountFold(id, title), head = $(`${id}-head`), line = $(`${id}-sub`);
  let said = '';
  const write = (): void => { if (line.textContent !== said) line.textContent = said; };
  const open = (): boolean => head.getAttribute('aria-expanded') === 'true';
  // After the fold's own listener, which writes its fixed line.
  head.addEventListener('click', () => { write(); onToggle?.(); });
  return { render(summary) { said = summary; fold.render(); write(); }, reset() { fold.reset(); write(); }, open };
}
