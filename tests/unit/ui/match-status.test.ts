import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang } from '../../../src/i18n';
import { mountMatchStatus, type MatchStatusView } from '../../../src/ui/components/match-status';
import { stubDocument } from './fake-dom';

/** Minimal DOM with observable text writes: detects repeated live-region mutations. */
class Element {
  id = '';
  hidden = false;
  style = { cssText: '' };
  attributes = new Map<string, string>();
  children: Element[] = [];
  parentElement: Element | null = null;
  writes: string[] = [];
  private text = '';
  get textContent(): string { return this.text; }
  set textContent(value: string) { this.text = value; this.writes.push(value); }
  setAttribute(name: string, value: string): void { this.attributes.set(name, value); }
  getAttribute(name: string): string | null { return this.attributes.get(name) ?? null; }
  append(...nodes: Element[]): void { for (const node of nodes) { node.parentElement = this; this.children.push(node); } }
  after(...nodes: Element[]): void { this.parentElement?.append(...nodes); }
}

let created: Element[];
let canvas: Element;
let view: MatchStatusView;
const regions = () => ({
  description: created.find(el => el.id === canvas.getAttribute('aria-describedby')?.split(' ').at(-1))!,
  live: created.find(el => el.getAttribute('role') === 'status')!,
});

beforeEach(() => {
  setLang('en');
  created = [];
  stubDocument({ createElement: () => { const el = new Element(); created.push(el); return el; } });
  canvas = new Element();
  new Element().append(canvas);
  view = { identity: 1, active: true, maxSets: 5, score: [4, 7], sets: [0, 0], setScores: [], names: ['Alex <b>One</b>', 'Beatrice Full Name'], server: 0, over: false, matchPoint: [] };
});
afterEach(() => { vi.unstubAllGlobals(); setLang('de'); });
const mount = () => mountMatchStatus(canvas as unknown as HTMLCanvasElement, () => view);

describe('semantic match status', () => {
  it('associates a non-live description with the canvas and preserves existing descriptions', () => {
    canvas.setAttribute('aria-describedby', 'controls');
    mount().render();
    const { description, live } = regions();
    expect(description).toBeDefined();
    expect(canvas.getAttribute('aria-describedby')).toBe(`controls ${description.id}`);
    expect(description.getAttribute('aria-live')).not.toBe('polite');
    expect(live.attributes).toEqual(new Map([['role', 'status'], ['aria-live', 'polite'], ['aria-atomic', 'true']]));
    expect(description.style.cssText).toContain('clip');
    expect(description.hidden).toBe(false);
    expect(description.textContent).toContain('Best of 5.');
    expect(description.textContent).toContain('Score: player 1, Alex <b>One</b>, 4; player 2, Beatrice Full Name, 7.');
    expect(description.textContent).toContain('Sets: player 1, Alex <b>One</b>, 0; player 2, Beatrice Full Name, 0.');
    expect(description.textContent).toContain('5 sets unplayed.');
    expect(live.textContent).toBe('');
  });

  it('describes ordered canonical winners, winner-first scores and an unplayed final slot', () => {
    view = { ...view, maxSets: 3, sets: [0, 2], setScores: [[12, 15], [8, 15]] };
    mount().render();
    const { description, live } = regions();
    expect(description.textContent).toContain('Set 1: player 2, Beatrice Full Name, 15–12. Set 2: player 2, Beatrice Full Name, 15–8.');
    expect(description.textContent).toContain('1 set unplayed.');
    expect(live.textContent).toBe(''); // Existing history is never replayed on mount.
  });

  it('announces each completion, including the final set, once across rerenders and language changes', () => {
    const status = mount();
    const { live, description } = regions();
    view = { ...view, sets: [0, 1], setScores: [[12, 15]] };
    status.render();
    expect(live.textContent).toBe('Player 2, Beatrice Full Name, won set 1, 15–12.');
    const writes = live.writes.length;
    status.render();
    setLang('de'); status.render();
    expect(live.writes.length).toBe(writes);
    expect(description.textContent).toContain('Satz 1: Spieler 2, Beatrice Full Name, 15:12.');
    view = { ...view, sets: [0, 3], setScores: [[12, 15], [7, 15], [9, 15]] };
    status.render();
    expect(live.textContent).toBe('Spieler 2, Beatrice Full Name, gewinnt Satz 2, 15:7. Spieler 2, Beatrice Full Name, gewinnt Satz 3, 15:9.');
  });

  it('retains announcement identity across rollback and inactive reconnect, then resets on a new match', () => {
    const status = mount();
    view = { ...view, sets: [1, 0], setScores: [[15, 2]] }; status.render();
    const { live, description } = regions();
    view = { ...view, setScores: [] }; status.render();
    view = { ...view, setScores: [[15, 2]] }; status.render();
    expect(live.writes.filter(s => s.includes('won set 1'))).toHaveLength(1);
    view = { ...view, active: false }; status.render();
    expect([live.hidden, description.hidden, live.textContent, description.textContent]).toEqual([true, true, '', '']);
    view = { ...view, active: true }; status.render();
    expect(live.textContent).toBe('');
    view = { ...view, identity: 2, sets: [0, 0], setScores: [] }; status.render();
    view = { ...view, sets: [1, 0], setScores: [[15, 2]] }; status.render();
    expect(live.writes.filter(s => s.includes('won set 1'))).toHaveLength(2);
  });

  it('does not assign a tied malformed history entry and describes single-set matches', () => {
    view = { ...view, maxSets: 1, setScores: [[15, 15]] };
    const status = mount(); status.render();
    expect(regions().description.textContent).toContain('Single set.');
    expect(regions().description.textContent).not.toContain('Set 1: player');
    expect(regions().live.textContent).toBe('');
  });
  it('names the canvas as an image in both languages (#837)', () => {
    mount().render();
    expect(canvas.getAttribute('role')).toBe('img');
    expect(canvas.getAttribute('aria-label')).toBe('Beach volleyball match');
    setLang('de'); mount().render();
    expect(canvas.getAttribute('aria-label')).toBe('Beachvolleyball-Match');
  });

  it('skips the work while nothing changed and refreshes on each input change', () => {
    const status = mount();
    const { description } = regions();
    description.textContent = 'sentinel';
    status.render();
    expect(description.textContent).toBe('sentinel');
    setLang('de'); status.render();
    expect(description.textContent).not.toBe('sentinel');
    const german = description.textContent;
    description.textContent = 'sentinel';
    view = { ...view, names: ['Alex', 'Beatrice'] }; status.render();
    expect(description.textContent).toContain('Alex');
    expect(description.textContent).not.toBe(german);
    description.textContent = 'sentinel';
    view = { ...view, setScores: [[11, 5]] }; status.render();
    expect(description.textContent).not.toBe('sentinel');
    description.textContent = 'sentinel';
    view = { ...view, active: false }; status.render();
    expect(description.textContent).toBe('');
  });

  it('announces each point once with the new score and the server, and never on mount (#837)', () => {
    const status = mount();
    const { live } = regions();
    expect(live.textContent).toBe('');
    view = { ...view, score: [5, 7], server: 0 };
    status.render();
    expect(live.textContent).toBe('Point for player 1, Alex <b>One</b>. Score 5–7. Player 1, Alex <b>One</b>, serves.');
    const writes = live.writes.length;
    status.render(); status.render();
    expect(live.writes.length).toBe(writes);   // rerenders during a rally stay silent
    view = { ...view, score: [5, 8], server: 1 };
    status.render();
    expect(live.textContent).toBe('Point for player 2, Beatrice Full Name. Score 5–8. Player 2, Beatrice Full Name, serves.');
  });

  it('names the match point in the point announcement (#2527)', () => {
    const status = mount();
    const { live } = regions();
    view = { ...view, score: [4, 8], server: 1, matchPoint: [1] };
    status.render();
    expect(live.textContent).toBe('Point for player 2, Beatrice Full Name. Score 4–8. Player 2, Beatrice Full Name, serves. Match point for player 2, Beatrice Full Name.');
    view = { ...view, score: [5, 8], server: 0, matchPoint: [0, 1] };
    status.render();
    expect(live.textContent).toBe('Point for player 1, Alex <b>One</b>. Score 5–8. Player 1, Alex <b>One</b>, serves. Match point for both players.');
    view = { ...view, score: [6, 8], server: 0, matchPoint: [] };
    status.render();
    expect(live.textContent).toBe('Point for player 1, Alex <b>One</b>. Score 6–8. Player 1, Alex <b>One</b>, serves.');
  });

  it('leaves a set-winning point to the set announcement and stays quiet on a score reset (#837)', () => {
    const status = mount();
    const { live } = regions();
    view = { ...view, score: [15, 12], sets: [1, 0], setScores: [[15, 12]] };
    status.render();
    expect(live.textContent).toBe('Player 1, Alex <b>One</b>, won set 1, 15–12.');
    view = { ...view, score: [0, 0] };
    status.render();
    expect(live.textContent).toBe('Player 1, Alex <b>One</b>, won set 1, 15–12.');
  });

  it('announces the end of the match and its winner once (#837)', () => {
    const status = mount();
    const { live } = regions();
    view = { ...view, maxSets: 1, score: [15, 9], sets: [1, 0], setScores: [[15, 9]], over: true };
    status.render();
    expect(live.textContent).toBe('Player 1, Alex <b>One</b>, won set 1, 15–9. Match over. Player 1, Alex <b>One</b>, wins 1–0 in sets.');
    const writes = live.writes.length;
    status.render();
    expect(live.writes.length).toBe(writes);
    view = { ...view, identity: 2, score: [0, 0], sets: [0, 0], setScores: [], over: false };
    status.render();
    view = { ...view, maxSets: 1, sets: [0, 1], setScores: [[3, 15]], score: [3, 15], over: true };
    status.render();
    expect(live.textContent).toContain('Match over. Player 2, Beatrice Full Name, wins 1–0 in sets.');
  });
});
