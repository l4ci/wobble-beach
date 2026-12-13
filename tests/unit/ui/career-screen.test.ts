import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { careerHtml, mountCareer, type CareerScreenPorts } from '../../../src/ui/screens/career';
import { stubDom } from '../../support/dom-stub';
import { careerEntry } from '../../../src/ui/screens/career-model';
import { CAREER, CAREER_LENGTH } from '../../../src/data/career';
import { setLang } from '../../../src/i18n';

const ladder = CAREER.flatMap(l => l.opponents);
/** Each opponent's `<li>` in ladder order. */
const rows = (html: string) => [...html.matchAll(/<li class="career-opp"[^]*?<\/li>/g)].map(m => m[0]);

describe('career screen (#1725 T3)', () => {
  beforeEach(() => setLang('en'));

  it('a fresh career highlights the first opponent with Play and locks the rest', () => {
    const r = rows(careerHtml(0, true));
    expect(r).toHaveLength(CAREER_LENGTH);
    expect(r[0]).toContain('data-state="next"');
    expect(r[0]).toContain('class="btn primary" data-career="sunny">Play</button>');
    for (const row of r.slice(1)) {
      expect(row).toContain('data-state="locked"');
      expect(row).not.toContain('data-career=');
    }
  });

  it('shows each opponent with name, look, level and state, and marks the four bosses', () => {
    const r = rows(careerHtml(7, true));
    ladder.forEach((o, i) => {
      expect(r[i]).toContain(`data-opponent="${o.id}"`);
      expect(r[i]).toContain(`data-thumb="${o.skin.parts[0]}"`);
      expect(r[i]).toContain(['Easy', 'Medium', 'Hard'][o.level]);
      expect(r[i]).toContain(`data-state="${i < 7 ? 'beaten' : i === 7 ? 'next' : 'locked'}"`);
      expect(r[i].includes('data-boss')).toBe(o.boss);
      expect(r[i].includes('class="career-boss"')).toBe(o.boss);
    });
    expect(r.filter(row => row.includes('data-boss'))).toHaveLength(4);
    expect(r[0]).toContain('>Play again</button>');
    expect(r[7]).toContain('>Play</button>');
  });

  it('a boss names its rules in the rule-pill words (#1823) and its first-win gold until beaten', () => {
    const [boss] = rows(careerHtml(4, true)).filter(row => row.includes('data-opponent="coral"'));
    expect(boss).toContain('<div class="career-rules"><span>Best of 3</span> · <span>Net height ×1.3</span></div>');
    expect(boss).toContain('First win: +150 gold');
    expect(rows(careerHtml(5, true))[4]).not.toContain('First win');
  });

  it('marks a finished league as done', () => {
    expect(careerHtml(5, true)).toContain('<section class="career-league" data-league="rookie" data-done');
    expect(careerHtml(4, true)).not.toContain('data-done');
  });

  it('the complete career shows its closing state and no next opponent', () => {
    const html = careerHtml(CAREER_LENGTH, true);
    expect(html).toContain('<div class="career-done" role="status">');
    expect(html).toContain('Career complete! You beat all 20 opponents.');
    expect(html).not.toContain('data-state="next"');
    expect(careerHtml(CAREER_LENGTH - 1, true)).not.toContain('career-done');
  });

  it('without a start port or profile no opponent offers Play', () => {
    expect(careerHtml(3, false)).not.toContain('data-career=');
    expect(careerHtml(3, false)).toContain('Create a profile to play the career.');
  });

  it('the play-screen entry names the next opponent, or the complete career', () => {
    expect(careerEntry(0)).toEqual({ name: 'Sunny', label: 'Next: Sunny', thumb: ladder[0].skin.parts[0] });
    expect(careerEntry(1)).toEqual({ name: 'Chef Remy', label: 'Next: Chef Remy', thumb: ladder[1].skin.parts[0] });
    expect(careerEntry(CAREER_LENGTH)).toEqual({ name: 'Complete', label: 'Complete', thumb: ladder[CAREER_LENGTH - 1].skin.parts[0] });
  });
});

describe('career screen Back (#2408)', () => {
  afterEach(() => vi.unstubAllGlobals());
  /** Opens the screen (from the given origin, or as the play-screen entry does) and presses its Close. */
  function close(...from: [] | ['menu' | 'play']) {
    const d = stubDom(), show = vi.fn(), to = vi.fn();
    const ctx: CareerScreenPorts = { router: { show }, home: { to }, session: { profile: null, stats: {} }, query: { features: { career: true } as CareerScreenPorts['query']['features'] } };
    mountCareer(d.root, ctx).open(...from);
    expect(show).toHaveBeenCalledWith('m-career');
    d.get('career-back').fire('click');
    return to;
  }
  it('returns to the home screen when the Career quick play button opened it', () => {
    expect(close('menu')).toHaveBeenCalledExactlyOnceWith('m-step1');
  });
  it('returns to the play screen when its entry there opened it', () => {
    expect(close('play')).toHaveBeenCalledExactlyOnceWith('m-sub');
    expect(close()).toHaveBeenCalledExactlyOnceWith('m-sub');
  });
});
