import type { TrialNumbers, TrialPorts } from '../contracts/playtest';
import { applyI18n } from '../i18n-dom';
import { insertBefore } from './types';

const HTML = `<div id="trial-bar" data-over-match role="group" aria-labelledby="trial-bar-name" hidden>
    <span id="trial-bar-name"></span>
    <button id="trial-bar-swap" type="button"></button>
    <button id="trial-bar-back" type="button" data-i18n="admin.trial.back"></button>
  </div>`;

/** The bar over a trial match (#3065): which numbers play, the same match with the other ones, and the way back to the page. */
export function mountTrialBar(ports: TrialPorts): { show(trial: TrialNumbers): void; hide(): void } {
  const el = insertBefore('help', 'trial-bar', HTML), one = (id: string): HTMLElement => el.querySelector<HTMLElement>(`#trial-bar-${id}`)!;
  let trial: TrialNumbers | null = null;
  // A mouse press must not focus a button: a focused button would take Space from the match.
  el.addEventListener('mousedown', e => { e.preventDefault(); });
  const show = (next: TrialNumbers): void => {
    trial = next;
    one('name').dataset.i18n = next.plays === 'typed' ? 'admin.trial.typed' : 'admin.trial.now';
    one('swap').dataset.i18n = next.plays === 'typed' ? 'admin.trial.toNow' : 'admin.trial.toTyped';
    applyI18n(el); el.hidden = false;
  };
  one('swap').addEventListener('click', () => {
    if (!trial) return;
    const next: TrialNumbers = { ...trial, plays: trial.plays === 'typed' ? 'now' : 'typed' };
    void ports.start(next).then(started => { if (started) show(next); });
  });
  one('back').addEventListener('click', () => { ports.leave(); });
  return { show, hide() { trial = null; el.hidden = true; } };
}
