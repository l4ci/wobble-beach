import { icon } from './icon';
import { registry as achievements } from '../../render/icons/achievement-registry';
import { levelProgress, levelSegments, type GameAwardView, type LevelSegment } from '../../profile/economy';
import { getLang, t } from '../../i18n';
import { esc } from '../dom';
import { itemLabel } from '../item-label';

/** Cards at game over: only sides with an award. */
export function awardCards(awards: readonly [GameAwardView | null, GameAwardView | null]): GameAwardView[] {
  return awards.filter((a): a is GameAwardView => a !== null);
}

/**
 * Keyframes for the bar width across all levels passed. A level change is a jump
 * (two keyframes, same offset: 100 % then 0 %), so ONE animation carries fill, jump and refill.
 * Offsets follow the distance covered; the easing is set per keyframe so the jump is fixed in time.
 */
export function barKeyframes(segs: readonly LevelSegment[]): Keyframe[] {
  const total = segs.reduce((n, s) => n + (s.to - s.from), 0) || 1, easing = BAR_EASING;
  const fill = segs.length > 1 ? FILL_SHARE : 1;
  const kf: Keyframe[] = [{ offset: 0, width: `${segs[0].from * 100}%`, easing }];
  let done = 0;
  segs.forEach((s, i) => {
    done += s.to - s.from;
    const offset = i === segs.length - 1 ? fill : done / total * fill;
    kf.push({ offset, width: `${s.to * 100}%`, easing });
    if (i < segs.length - 1) kf.push({ offset, width: '0%', easing });
  });
  // Hold point at the end: the rest of the duration belongs to the pop, even when the gain ends exactly on the threshold
  if (fill < 1) kf.push({ offset: 1, width: kf[kf.length - 1].width, easing });
  return kf;
}

/** Offset of the first level jump (0..FILL_SHARE) or null without level-up; after the bar there is always time for the pop. */
export function jumpOffset(segs: readonly LevelSegment[]): number | null {
  if (segs.length < 2) return null;
  const total = segs.reduce((n, s) => n + (s.to - s.from), 0) || 1;
  return (segs[0].to - segs[0].from) / total * FILL_SHARE;
}

const BAR_EASING = 'cubic-bezier(.3,1,.4,1)';
const BAR_MS = 1600, BAR_DELAY_MS = 500, POP_MS = 320;
/** Share of the duration for the bar fill on level-up; the rest is the pop. */
const FILL_SHARE = 1 - POP_MS / BAR_MS;

/**
 * Slim reward block (#581, #935): streak above the counters (+XP, +Gold), below it the level pill with bar
 * and, on level-up, "Level up!" under the bar. With two cards of which only one has a streak, `reserveStreak`
 * keeps an invisible row free so the counters of both cards stay level.
 * The breakdown (gold parts, factor, streak bonus) is no longer shown here.
 */
export function cardHtml(a: GameAwardView, segs: readonly LevelSegment[], reserveStreak = false, color?: string): string {
  const { level } = levelProgress(a.xpAfter), before = segs[0].level, up = segs.length > 1;
  const num = up ? `<b class="old">${before}</b><b class="new">${level}</b>` : `<b>${level}</b>`;
  const streak = a.streakCount ? `<div class="awline streak">${icon('achievement:flame', achievements)} ${t('screens.go.streak', { n: a.streakCount })}</div>`
    : reserveStreak ? '<div class="awslot" aria-hidden="true">&nbsp;</div>' : '';
  const weekend = a.weekendExtraXp || a.weekendExtraGold ? `<div class="awline weekend"><b>${t('screens.weekend.title')}</b><span>${t('screens.go.xp', { n: a.weekendExtraXp ?? 0 })} · ${t('screens.go.gold', { n: a.weekendExtraGold ?? 0 })}</span></div>` : '';
  const levelItems = (a.levelItems ?? []).map(id => `<div class="awline levelitem">${t('screens.go.levelItem', { name: esc(itemLabel(id)) })}</div>`).join('');
  // One line for the level-up and its gold: a second line would push the card into the stats on small screens.
  const levelUp = a.levelGold ? `<div class="awline${up ? ' levelup' : ''} levelgold">${t(up ? 'screens.go.levelUpGold' : 'screens.go.levelGold', { n: a.levelGold })}</div>`
    : up ? `<div class="awline levelup">${t('screens.go.levelUp')}</div>` : '';
  // The first-win gold of a career opponent (#1725): its own line, outside the match totals and the Weekend Bonus.
  const career = a.careerGold ? `<div class="awline careergold">${t('screens.go.careerGold', { name: esc(a.careerName ?? ''), n: a.careerGold })}</div>` : '';
  const firstWin = a.firstWinGold ? `<div class="awline firstwingold">${t('screens.go.firstWinGold', { n: a.firstWinGold })}</div>` : '';
  // On the result board (#1204) the card is a light card on sand and names its side with the player's colour.
  const who = color === undefined ? '' : `<div class="who" aria-hidden="true"><span class="av" style="--av:${esc(color)}"></span>${esc(a.name)}</div>`;
  return `<div class="award" role="group" aria-label="${esc(a.name)}">${who}${streak}${weekend}<div class="awtotals"><span class="plus">${t('screens.go.xp', { n: a.xp })}</span><span class="plus gold">${t('screens.go.gold', { n: a.gold })}</span></div>`
    + `<div class="lvpill"><span class="lvbadge">${t('screens.go.lv')} <span class="lvnum">${num}</span></span><div class="xpbar"><i style="width:${segs[segs.length - 1].to * 100}%"></i></div></div>`
    + `${levelUp}${levelItems}${career}${firstWin}</div>`;
}

/** Starts exactly one animation per element on each card (Web Animations API; `fill: both` holds the end state, `finish()` jumps there). */
function animateCard(card: HTMLElement, segs: readonly LevelSegment[]): void {
  const timing: KeyframeAnimationOptions = { duration: BAR_MS, delay: BAR_DELAY_MS, fill: 'both', easing: 'linear' };
  card.querySelector('.xpbar i')!.animate(barKeyframes(segs), timing);
  const j = jumpOffset(segs); if (j === null) return;
  const end = Math.min(1, j + POP_MS / BAR_MS), start = Math.min(j, end);
  card.querySelector('.lvnum .old')!.animate([{ offset: 0, opacity: 1 }, { offset: start, opacity: 1 }, { offset: end, opacity: 0 }, { offset: 1, opacity: 0 }], timing);
  card.querySelector('.lvnum .new')!.animate([
    { offset: 0, opacity: 0, transform: 'scale(.6)' }, { offset: start, opacity: 0, transform: 'scale(.6)' },
    { offset: end, opacity: 1, transform: 'scale(1.35)', easing: 'cubic-bezier(.3,1.6,.6,1)' }, { offset: 1, opacity: 1, transform: 'scale(1)' },
  ], timing);
}

type AwardTuple = readonly [GameAwardView | null, GameAwardView | null];
const NO_AWARDS: AwardTuple = [null, null];

/**
 * Presents already-credited rewards; repeated frame renders keep the current animations.
 * `colors` (one per side) adds the name line with the side's colour, as the result board shows it (#1204).
 */
export function createAwardPresenter(root: HTMLElement): (awards: AwardTuple, progression: boolean, colors?: readonly [string, string]) => void {
  const container = root.querySelector<HTMLElement>('.awards')!;
  let shownAwards: AwardTuple | null = null, shownLang = getLang(), shownColors: string | undefined;
  return (awards, progression, colors) => {
    const current = progression ? awards : NO_AWARDS, lang = getLang(), colorKey = colors?.join();
    if (shownAwards === current && shownLang === lang && shownColors === colorKey) return;
    shownAwards = current; shownLang = lang; shownColors = colorKey;
    const cards = awardCards(current);
    container.replaceChildren();
    root.classList.toggle('hasawards', cards.length > 0);
    root.classList.toggle('twoawards', cards.length > 1);
    const reserveStreak = cards.length > 1 && cards.some(a => a.streakCount);
    current.forEach((a, side) => {
      if (!a) return;
      const segs = levelSegments(a.xpBefore, a.xpAfter);
      container.insertAdjacentHTML('beforeend', cardHtml(a, segs, reserveStreak, colors?.[side]));
      animateCard(container.lastElementChild as HTMLElement, segs);
    });
  };
}
