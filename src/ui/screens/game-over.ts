import type { GameMode } from '../../config/rules';
import { levelProgress, levelSegments, type GameAwardView, type LevelSegment } from '../../profile/economy';
import { esc } from '../dom';
import type { UiContext } from '../context';
import type { ScreenHandle } from './types';
import { insertBefore } from './types';
import { getLang, t } from '../../i18n';

export interface GameOverButton { id: string; label: string; primary: boolean }

/** Buttons am Spielende: Turnier führt nur zurück zum Spielplan, sonst neue Runde oder Hauptmenü. */
export function gameOverButtons(mode: GameMode): GameOverButton[] {
  if (mode === 'tournament') return [{ id: 'go-plan', label: t('screens.go.plan'), primary: true }];
  return [
    { id: 'go-new', label: t('screens.go.new'), primary: true },
    { id: 'go-exit', label: t('screens.go.exit'), primary: false },
  ];
}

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
  return `<div class="award" aria-label="${esc(a.name)}"><div class="row"><span class="plus">${t('screens.go.xp', { n: a.xp })}</span><span class="plus gold">${t('screens.go.gold', { n: a.gold })}</span></div>`
    + (a.seriesBonus ? `<div class="seriesbonus">${t('screens.go.series', { n: a.seriesBonus })}</div>` : '')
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

/** Bot gegen Bot startet selbst neu, dort gibt es nichts zu bestätigen; online hat das Overlay `online-end`. */
export function gameOverVisible(phase: string, mode: GameMode): boolean {
  return phase === 'over' && mode !== 'bots' && mode !== 'online';
}

const HTML = `<div id="gameover" hidden>
    <div class="awards"></div>
    <div class="plist"></div>
  </div>`;

/** Overlay über dem Canvas; kein Router-Screen (das Menü bleibt zu, die Eingabe läuft weiter). */
export function mountGameOver(ctx: UiContext): ScreenHandle {
  const el = insertBefore('help', 'gameover', HTML);
  const list = el.querySelector<HTMLElement>('.plist')!, awards = el.querySelector<HTMLElement>('.awards')!;
  const act: Record<string, () => void> = {
    'go-new': () => ctx.actions.newRound(),
    'go-exit': () => ctx.actions.exitToMenu(),
    'go-plan': () => ctx.actions.showTournament(),
  };
  const NO_AWARDS: [null, null] = [null, null];
  // Puristen-Modus: ohne sichtbaren Fortschritt keine Belohnungskarten
  const awardsNow = () => ctx.query.features.progression ? ctx.session.lastAwards : NO_AWARDS;
  let shownMode: GameMode | null = null, shownAwards: unknown = null, shownLang = getLang();
  const def = { id: 'gameover', group: 'overlay' as const };
  return {
    el, def,
    /** Pro Frame aufgerufen: Sichtbarkeit aus Phase/Modus ableiten, Buttons nur bei Moduswechsel neu bauen. */
    render() {
      const { mode } = ctx.session, { phase } = ctx.query;
      const show = gameOverVisible(phase, mode);
      if (el.hidden === show) el.hidden = !show;
      if (!show) return;
      // Karten nur bei neuem Award-Tupel bauen (pro Spiel ein neues): render() läuft jeden Frame, die Animation darf nicht neu starten
      // Sprachwechsel: Karten und Buttons neu bauen (Texte stehen im HTML)
      const langChanged = shownLang !== getLang();
      if (langChanged) { shownLang = getLang(); shownAwards = null; shownMode = null; }
      if (shownAwards !== awardsNow()) {
        shownAwards = awardsNow();
        awards.replaceChildren(); el.classList.toggle('hasawards', awardCards(awardsNow()).length > 0); el.classList.toggle('twoawards', awardCards(awardsNow()).length > 1);
        for (const a of awardCards(awardsNow())) {
          awards.insertAdjacentHTML('beforeend', cardHtml(a, levelSegments(a.xpBefore, a.xpAfter)));
          animateCard(awards.lastElementChild as HTMLElement, levelSegments(a.xpBefore, a.xpAfter));
        }
      }
      if (shownMode === mode) return;
      shownMode = mode;
      list.replaceChildren();
      for (const b of gameOverButtons(mode)) {
        const btn = document.createElement('button');
        btn.id = b.id; btn.textContent = b.label; btn.className = b.primary ? 'fly d1' : 'fly d2 dim';
        btn.addEventListener('click', act[b.id]);
        list.append(btn);
      }
    },
  };
}
