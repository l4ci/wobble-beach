import type { TrialNumbers, TrialPorts } from '../contracts/playtest';
import { applyI18n } from '../i18n-dom';
import { insertBefore } from './types';

const HTML = `<div id="trial-bar" data-over-match role="group" aria-labelledby="trial-bar-name" hidden>
    <span id="trial-bar-name"></span>
    <button id="trial-bar-swap" type="button"></button>
    <button id="trial-bar-back" type="button" data-i18n="admin.trial.back"></button>
  </div>`;

/** The bar over a trial match (#3065): which numbers play, the same match with the other ones, and the way back to the page. It shows only while a trial is on court. */
export function mountTrialBar(ports: TrialPorts): void {
  const el = insertBefore('help', 'trial-bar', HTML), one = (id: string): HTMLElement => el.querySelector<HTMLElement>(`#trial-bar-${id}`)!;
  let trial: TrialNumbers | null = null;
  // A mouse press must not focus a button: a focused button would take Space from the match.
  el.addEventListener('mousedown', e => { e.preventDefault(); });
  ports.watch(next => {
    trial = next; el.hidden = !next;
    if (!next) return;
    one('name').dataset.i18n = next.plays === 'typed' ? 'admin.trial.typed' : 'admin.trial.now';
    one('swap').dataset.i18n = next.plays === 'typed' ? 'admin.trial.toNow' : 'admin.trial.toTyped';
    applyI18n(el);
  });
  one('swap').addEventListener('click', () => {
    if (!trial) return;
    void ports.start({ ...trial, plays: trial.plays === 'typed' ? 'now' : 'typed' }, () => true);   // its code is loaded: a trial is on court
  });
  one('back').addEventListener('click', () => { ports.leave(); });
}
