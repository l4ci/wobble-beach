import { icon } from './icon';
import { registry as achievements } from '../../render/icons/achievement-registry';
import { levelProgress, levelSegments, type GameAwardView, type LevelSegment } from '../../profile/economy';
import { getLang, t, textArrivals } from '../../i18n';
import { esc } from '../dom';
import { itemLabel } from '../item-label';
import { REWARD_SOUNDS, rewardSound, type RewardSound } from '../../audio/reward-sounds';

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

const levelItemText = (id: string): string => t('screens.go.levelItem', { name: itemLabel(id) });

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
  const levelItems = (a.levelItems ?? []).map(id => `<div class="awline levelitem">${esc(levelItemText(id))}</div>`).join('');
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

/** The biggest reward of one card (#2300): an unlocked item, else a level-up, else gold; null for a card without any. */
export function cardReward(a: GameAwardView, segs: readonly LevelSegment[]): RewardSound | null {
  const gold = a.gold + (a.firstWinGold ?? 0) + (a.careerGold ?? 0);   // level gold comes with a level-up
  return a.levelItems?.length ? 'item' : segs.length > 1 ? 'levelUp' : gold > 0 ? 'gold' : null;
}

/**
 * The one sound of a result board (#2300 AC-5): the biggest reward of all its cards, when the bar shows it. A level-up or an
 * item sounds as the level number pops, gold as the bar lands. With two cards the earlier moment of that reward wins.
 */
export function boardCue(cards: readonly { reward: RewardSound | null; segs: readonly LevelSegment[] }[]): { reward: RewardSound; ms: number } | null {
  let best: { reward: RewardSound; ms: number } | null = null;
  for (const { reward, segs } of cards) {
    if (!reward) continue;
    const ms = BAR_DELAY_MS + (reward === 'gold' ? 1 : jumpOffset(segs) ?? 1) * BAR_MS;
    if (!best || REWARD_SOUNDS.indexOf(reward) > REWARD_SOUNDS.indexOf(best.reward) || (reward === best.reward && ms < best.ms)) best = { reward, ms };
  }
  return best;
}

/** Award containers of the mounted result boards; a press skips their animations. */
const boards = new Set<HTMLElement>();
/**
 * #2300 AC-4: a press during the XP bar jumps every reward animation of a shown board to its end (`fill: both` holds the
 * same end state as the full run), and the board's reward sound with it. It takes nothing from the press: the listeners
 * neither stop nor prevent it, so the press still does its own job (activates the button, moves the focus, starts a round).
 */
export function skipAwardAnimations(): void {
  for (const board of boards) {
    if (!board.getClientRects().length) continue;
    for (const a of board.getAnimations({ subtree: true })) if (a.playState !== 'finished') a.finish();
  }
}
let listening = false;
function listenForSkip(): void {
  if (listening) return;
  listening = true;
  // Capture: the skip sees the press before any handler, also one that stops it. A gamepad press comes from the input layer.
  document.addEventListener('pointerdown', skipAwardAnimations, true);
  // A held key repeats: only a new press skips, so a key held since the rally does not skip the bar as the board appears.
  document.addEventListener('keydown', e => { if (!e.repeat) skipAwardAnimations(); }, true);
}

type AwardTuple = readonly [GameAwardView | null, GameAwardView | null];
const NO_AWARDS: AwardTuple = [null, null];

/**
 * Presents already-credited rewards; repeated frame renders keep the current animations.
 * `colors` (one per side) adds the name line with the side's colour, as the result board shows it (#1204).
 */
export function createAwardPresenter(root: HTMLElement): (awards: AwardTuple, progression: boolean, colors?: readonly [string, string]) => void {
  const container = root.querySelector<HTMLElement>('.awards')!;
  boards.add(container); listenForSkip();
  let shownAwards: AwardTuple | null = null, shownLang = getLang(), shownColors: string | undefined, shownTexts = 0;
  /** Times the board's reward sound on the document timeline, like the bar, so a skip or a finished run sounds it. */
  let cue: Animation | null = null;
  return (awards, progression, colors) => {
    const current = progression ? awards : NO_AWARDS, lang = getLang(), colorKey = colors?.join();
    if (shownAwards === current && shownLang === lang && shownColors === colorKey) {
      // Item names are late texts (#2947): when they arrive, only their lines change, so the bar and the sound run on.
      if (shownTexts !== textArrivals()) {
        shownTexts = textArrivals();
        const ids = current.flatMap(a => a?.levelItems ?? []);
        container.querySelectorAll('.levelitem').forEach((line, i) => { line.textContent = levelItemText(ids[i]); });
      }
      return;
    }
    const fresh = shownAwards !== current;
    shownAwards = current; shownLang = lang; shownColors = colorKey; shownTexts = textArrivals();
    // Once per new result, not per repaint (language, colours): the same rule as a merged toast (#2349).
    if (fresh) {
      cue?.cancel(); cue = null;
      const sound = boardCue(current.filter((a): a is GameAwardView => a !== null).map(a => {
        const segs = levelSegments(a.xpBefore, a.xpAfter);
        return { reward: cardReward(a, segs), segs };
      }));
      if (sound) {
        cue = container.animate([], { duration: sound.ms });
        // A board that hid before its cue (the opponent left, a new round) stays silent. A skipping press sounds the cue
        // in the microtask after the skip listener, before the press's own handlers can hide the board.
        cue.finished.then(() => { if (container.getClientRects().length) rewardSound(sound.reward); }, () => {});
      }
    }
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
