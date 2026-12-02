import { icon } from './icon';
import { registry as achievements } from '../../render/icons/achievement-registry';
import { levelProgress, levelSegments, type GameAwardView, type LevelSegment } from '../../profile/economy';
import { getLang, t } from '../../i18n';
import { esc } from '../dom';
import { itemLabel } from '../item-label';

/** Karten am Spielende: nur Seiten mit Award. */
export function awardCards(awards: readonly [GameAwardView | null, GameAwardView | null]): GameAwardView[] {
  return awards.filter((a): a is GameAwardView => a !== null);
}

/**
 * Keyframes für die Balkenbreite über alle durchlaufenen Level. Ein Level-Wechsel ist ein Sprung
 * (zwei Keyframes, gleicher Offset: 100 % dann 0 %), damit EINE Animation Füllen, Sprung und Weiterfüllen trägt.
 * Offsets folgen der zurückgelegten Strecke; die Easing steht je Keyframe, damit der Sprung zeitlich festliegt.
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
  // Haltepunkt am Ende: der Rest der Dauer gehört dem Pop, auch wenn der Zuwachs genau auf der Schwelle endet
  if (fill < 1) kf.push({ offset: 1, width: kf[kf.length - 1].width, easing });
  return kf;
}

/** Offset des ersten Level-Sprungs (0..FILL_SHARE) oder null ohne Level-Up; hinter dem Balken bleibt immer Zeit für den Pop. */
export function jumpOffset(segs: readonly LevelSegment[]): number | null {
  if (segs.length < 2) return null;
  const total = segs.reduce((n, s) => n + (s.to - s.from), 0) || 1;
  return (segs[0].to - segs[0].from) / total * FILL_SHARE;
}

const BAR_EASING = 'cubic-bezier(.3,1,.4,1)';
const BAR_MS = 1600, BAR_DELAY_MS = 500, POP_MS = 320;
/** Anteil der Dauer für das Balkenfüllen bei Level-Up; der Rest ist der Pop. */
const FILL_SHARE = 1 - POP_MS / BAR_MS;

/**
 * Schlanker Belohnungsblock (#581, #935): Serie über den Zählern (+XP, +Gold), darunter Level-Pille mit Balken
 * und bei Level-Up „Level up!“ unter dem Balken. `reserveStreak` hält bei zwei Karten, von denen nur eine
 * eine Serie hat, eine unsichtbare Zeile frei, damit die Zähler beider Karten auf einer Höhe bleiben.
 * Rechenwege (Gold-Teile, Faktor, Serienbonus) stehen hier nicht mehr.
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
  // On the result board (#1204) the card is a light card on sand and names its side with the player's colour.
  const who = color === undefined ? '' : `<div class="who" aria-hidden="true"><span class="av" style="--av:${esc(color)}"></span>${esc(a.name)}</div>`;
  return `<div class="award" role="group" aria-label="${esc(a.name)}">${who}${streak}${weekend}<div class="awtotals"><span class="plus">${t('screens.go.xp', { n: a.xp })}</span><span class="plus gold">${t('screens.go.gold', { n: a.gold })}</span></div>`
    + `<div class="lvpill"><span class="lvbadge">${t('screens.go.lv')} <span class="lvnum">${num}</span></span><div class="xpbar"><i style="width:${segs[segs.length - 1].to * 100}%"></i></div></div>`
    + `${levelUp}${levelItems}${career}</div>`;
}

/** Startet je Karte genau eine Animation pro Element (Web Animations API; `fill: both` hält den Endzustand, `finish()` springt dorthin). */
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
