import { levelProgress, levelSegments, type GameAwardView, type LevelSegment } from '../../profile/economy';
import { getLang, t } from '../../i18n';
import { esc } from '../dom';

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

export function cardHtml(a: GameAwardView, segs: readonly LevelSegment[]): string {
  const { level, left } = levelProgress(a.xpAfter), before = segs[0].level;
  const num = segs.length > 1 ? `<b class="old">${before}</b><b class="new">${level}</b>` : `<b>${level}</b>`;
  const parts = [
    a.goldPoints ? t('screens.go.goldPoints', { n: a.goldPoints }) : '',
    a.goldSets ? t('screens.go.goldSets', { n: a.goldSets }) : '',
    a.goldGame ? t('screens.go.goldGame', { n: a.goldGame }) : '',
  ].filter(Boolean);
  if (parts.length && a.goldFactor !== undefined && a.goldFactor !== 1) parts.push(t('screens.go.goldFactor', { f: a.goldFactor }));
  return `<div class="award" aria-label="${esc(a.name)}"><div class="row"><span class="plus">${t('screens.go.xp', { n: a.xp })}</span><span class="plus gold">${t('screens.go.gold', { n: a.gold })}</span></div>`
    + (parts.length ? `<div class="goldparts">${parts.join(' · ')}</div>` : '')
    + (a.streakCount ? `<div class="streak"><span class="streakn">${t('screens.go.streak', { n: a.streakCount })}</span><span class="streakm">${t('screens.go.streakMult', { m: ((a.streakTenths ?? 10) / 10).toFixed(1) })}</span></div>` : '')
    + (a.streakExtraXp || a.streakExtraGold ? `<div class="streakbonus">${t('screens.go.streakBonus', { xp: a.streakExtraXp ?? 0, gold: a.streakExtraGold ?? 0 })}</div>` : '')
    + `<div class="xpbar"><i style="width:${segs[segs.length - 1].to * 100}%"></i></div>`
    + `<div class="xpline"><span>${t('screens.go.lv')} <span class="lvnum">${num}</span></span><span>${t('screens.go.left', { left, next: level + 1 })}</span></div></div>`;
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

/** Presents already-credited rewards; repeated frame renders keep the current animations. */
export function createAwardPresenter(root: HTMLElement): (awards: AwardTuple, progression: boolean) => void {
  const container = root.querySelector<HTMLElement>('.awards')!;
  let shownAwards: AwardTuple | null = null, shownLang = getLang();
  return (awards, progression) => {
    const current = progression ? awards : NO_AWARDS, lang = getLang();
    if (shownAwards === current && shownLang === lang) return;
    shownAwards = current; shownLang = lang;
    const cards = awardCards(current);
    container.replaceChildren();
    root.classList.toggle('hasawards', cards.length > 0);
    root.classList.toggle('twoawards', cards.length > 1);
    for (const a of cards) {
      const segs = levelSegments(a.xpBefore, a.xpAfter);
      container.insertAdjacentHTML('beforeend', cardHtml(a, segs));
      animateCard(container.lastElementChild as HTMLElement, segs);
    }
  };
}
