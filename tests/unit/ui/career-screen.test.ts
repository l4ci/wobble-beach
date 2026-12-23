import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { careerHtml, mountCareer, type CareerScreenPorts } from '../../../src/ui/screens/career';
import { stubDom } from '../../support/dom-stub';
import { drawResultWobble } from '../../../src/render/skins/item-image';
import { loadSkinParts } from '../../../src/render/skins/registry';
import { enterScreen } from '../../../src/ui/screens/types';
import { CAREER_LOOK_COLOR, careerEntry } from '../../../src/ui/screens/career-model';
import { CAREER, CAREER_LENGTH } from '../../../src/data/career';
import { setLang } from '../../../src/i18n';

vi.mock('../../../src/render/skins/item-image', async original => ({ ...await original<object>(), drawResultWobble: vi.fn() }));
vi.mock('../../../src/render/skins/registry', async original => ({ ...await original<object>(), skinPartsLoaded: () => false, loadSkinParts: vi.fn(() => new Promise<void>(() => {})) }));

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
      expect(r[i]).toContain('<canvas class="career-look"');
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
    vi.stubGlobal('ResizeObserver', class { observe() {} });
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

describe('career figures (#2821)', () => {
  afterEach(() => vi.unstubAllGlobals());
  /** Mounts the list with laid-out canvases and reports their size, as the browser does once the screen shows. */
  function open(step = 7) {
    const d = stubDom(), scrolled = vi.fn(), resized: (() => void)[] = [];
    vi.stubGlobal('window', { devicePixelRatio: 1 });
    vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { resized.push(cb); } observe() {} disconnect() {} });
    const canvases = ladder.map(() => ({ dataset: {}, offsetHeight: 60 }));
    Object.assign(d.get('career-list'), { querySelectorAll: () => canvases, querySelector: () => ({ scrollIntoView: scrolled }) });
    const ctx = { router: { show: () => { d.get('m-career').hidden = false; } }, home: { to: vi.fn() }, session: { profile: { id: 'p' }, stats: { p: { careerStep: step } } }, query: { features: { career: true } } } as unknown as CareerScreenPorts;
    return { d, scrolled, handle: mountCareer(d.root, ctx), layout: () => resized.forEach(cb => cb()) };
  }

  it('draws every opponent with all its items in the one shared body colour', () => {
    vi.mocked(drawResultWobble).mockClear();
    const { handle, layout } = open();
    handle.open(); layout();
    const figures = vi.mocked(drawResultWobble).mock.calls.map(call => call[1]);
    expect(figures.map(f => f.skin)).toEqual(ladder.map(o => o.skin));
    expect(new Set(figures.map(f => f.fill))).toEqual(new Set([CAREER_LOOK_COLOR]));
  });

  it('loads only the parts the opponents wear', () => {
    vi.mocked(loadSkinParts).mockClear();
    const { handle, layout } = open();
    handle.open(); layout();
    expect(vi.mocked(loadSkinParts).mock.calls.flatMap(([refs]) => refs)).toEqual(ladder.map(o => o.skin));
  });

  it('brings the next opponent into view from its entry and from a direct address, once per showing', () => {
    const entry = open();
    entry.handle.open(); entry.handle.render();
    expect(entry.scrolled).toHaveBeenCalledTimes(1);
    // The address and the browser's Back and Forward show the screen and enter it; nothing renders it while it is hidden.
    const address = open(), screen = address.d.get('m-career');
    for (const showing of [1, 2]) {
      screen.hidden = false; enterScreen(address.handle); address.handle.render();
      expect(address.scrolled).toHaveBeenCalledTimes(showing);
      screen.hidden = true;
    }
  });
});
