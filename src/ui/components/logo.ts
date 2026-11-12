/**
 * Menü-Logo „Wobble Beach“ im Brawl-Stil: schwere Kontur, Verlaufsfüllung, leicht wackelnde Buchstaben.
 * Das O in WOBBLE ist ein Volleyball, der hüpft, sich langsam dreht und per Klick Drall bekommt.
 * Wackeln, Hüpfen und Dauerdrehen sind CSS (main-menu.css); nur der Klick-Drall läuft über rAF.
 */

/** Feste Verdrehung je Buchstabe (Grad), aus dem Entwurf übernommen: ((i*37)%11-5)*0.7. */
export const letterTilt = (i: number): number => Math.round(((i * 37) % 11 - 5) * 0.7 * 10) / 10;

/** Ballfelder und Nähte (ViewBox 100×100, Clip-Pfad #wb-logo-clip). Auch Quelle für Favicon und App-Icon (scripts/gen-seo-assets.mjs). */
export const BALL_PANELS = `<circle cx="50" cy="50" r="44" fill="#fff"/>
  <g clip-path="url(#wb-logo-clip)">
   <path d="M50 6 Q36 46 2 62 L0 0Z" fill="#ffd21f"/>
   <path d="M14 30Q50 25 86 28Q64.9 44.9 62.6 74.0Q48.9 38.1 14 30Z" fill="#2f8cff"/>
   <path d="M86 28 Q60 50 62 96 L100 100 100 0Z" fill="#ffd21f"/>
   <g fill="none" stroke="#1d2340" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M50 6 Q36 46 6 62"/><path d="M14 30Q44.9 38.1 62.6 74.0"/><path d="M86 28 Q60 50 62 93"/><path d="M14 30Q50 25 86 28"/>
   </g>
  </g>`;

/** Glanz und Außenkontur; liegen über den Feldern und drehen nicht mit. */
export const BALL_TOP = `<circle cx="50" cy="50" r="44" fill="url(#wb-logo-shine)"/><circle cx="50" cy="50" r="44" fill="none" stroke="#1d2340" stroke-width="7"/>`;

/** Clip-Pfad und Glanzverlauf, die BALL_PANELS und BALL_TOP referenzieren. */
export const BALL_DEFS = `<clipPath id="wb-logo-clip"><circle cx="50" cy="50" r="44"/></clipPath>
  <radialGradient id="wb-logo-shine" cx="35%" cy="30%" r="70%"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></radialGradient>`;

/** Ball-Markup; `id` und `defs` machen Element- und Clip-/Verlaufs-IDs eindeutig, wenn der Ball ein zweites Mal im DOM steht (404-Ansicht). */
export function ballHtml(id = 'm-logo-ball', defs = 'wb-logo'): string {
  const html = `<span class="logo-ball" id="${id}" aria-hidden="true"><span class="spin"><svg class="core" viewBox="0 0 100 100" focusable="false">
  <defs>${BALL_DEFS}</defs>
  ${BALL_PANELS}</svg></span><svg class="top" viewBox="0 0 100 100" focusable="false">
  ${BALL_TOP}</svg></span>`;
  return defs === 'wb-logo' ? html : html.replaceAll('wb-logo-', `${defs}-`);
}
const BALL = ballHtml();

/** Ein Logo-Wort; ● steht für den Ball. Klassen w1 (gelb) / w2 (weiß). */
export function logoWord(text: string, cls: string, ball = BALL): string {
  const parts = [...text].map((ch, i) => {
    if (ch === '●') return ball;
    return `<span class="L" data-t="${ch}" style="--r:${letterTilt(i)}deg;--d:${(i * -0.3).toFixed(1)}s">${ch}</span>`;
  });
  return `<span class="w ${cls}" aria-hidden="true">${parts.join('')}</span>`;
}

/** Markup des Logos; der Name steht für Screenreader im aria-label. */
export const LOGO_HTML = `<div class="logo fly" role="img" aria-label="Wobble Beach">${logoWord('W●BBLE', 'w1')}${logoWord('BEACH', 'w2')}</div>`;

/** Zweites Logo im DOM (Onboarding-Start): eigene Ball- und Clip-IDs, damit das Menü-Logo seine behält. */
export function logoHtml(ballId: string, defs: string): string {
  const ball = ballHtml(ballId, defs);
  return `<div class="logo fly" role="img" aria-label="Wobble Beach">${logoWord('W●BBLE', 'w1', ball)}${logoWord('BEACH', 'w2', ball)}</div>`;
}

/** Klicks auf den Ball in einem Menübesuch, die den versteckten Erfolg auslösen. */
export const LOGO_CLICK_GOAL = 12;

/** Zählt Treffer und meldet das Erreichen von `goal` genau einmal; `reset` beginnt einen neuen Besuch. */
export function createClickCounter(goal: number, onReach: () => void): { hit(): void; reset(): void } {
  let n = 0;
  return {
    hit() { if (++n === goal) onReach(); },
    reset() { n = 0; },
  };
}

/** Drall-Physik des Klick-Gimmicks: jeder Stoß addiert Tempo, Reibung bremst exponentiell. */
export const SPIN = { kick: 540, max: 5400, friction: 0.9, stop: 5 } as const;
export function spinStep(vel: number, dt: number): number {
  const v = vel * Math.exp(-dt * SPIN.friction);
  return v < SPIN.stop ? 0 : v;
}
export const kickSpin = (vel: number): number => Math.min(vel + SPIN.kick, SPIN.max);

/**
 * Klick/Tap auf den Ball: mehr Drall pro Klick, kurzer Pop. Die Schleife läuft nur, solange Drall da ist.
 * `onKick` läuft bei jedem Tap (Ton), `onRelease` einmalig beim ersten Loslassen (Touch zählt erst dann als Geste,
 * z. B. zum Entsperren von Audio). Beides wird übergeben, weil scripts/gen-seo-assets.mjs diese Datei ohne Audio-Module in Node lädt.
 */
export function bindLogoSpin(root: HTMLElement, onKick?: () => void, onRelease?: () => void, ballId = 'm-logo-ball'): void {
  const ball = root.querySelector<HTMLElement>(`#${ballId}`);
  const spin = ball?.querySelector<HTMLElement>('.spin');
  if (!ball || !spin) return;
  let angle = 0, vel = 0, pop = 0, last = 0, running = false;
  const frame = (now: number): void => {
    const dt = Math.min((now - last) / 1000, 0.05); last = now;
    angle = (angle + vel * dt) % 360; vel = spinStep(vel, dt); pop = Math.max(0, pop - dt * 5);
    spin.style.transform = `rotate(${angle}deg)`;
    ball.style.scale = String(1 + 0.18 * Math.sin(pop * Math.PI));
    if (vel > 0 || pop > 0) requestAnimationFrame(frame); else running = false;
  };
  ball.addEventListener('pointerdown', e => {
    e.stopPropagation();   // kein Szenen-Effekt (input/pointer.ts) für den Ball-Klick
    vel = kickSpin(vel); pop = 1;
    onKick?.();
    if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); }
  });
  if (onRelease) ball.addEventListener('pointerup', onRelease, { once: true });
}
