/**
 * Menu logo "Wobble Beach" in brawl style: heavy outline, gradient fill, slightly wobbling letters.
 * The O in WOBBLE is a volleyball that bounces, turns slowly and gets spin on click.
 * Wobble, bounce and steady rotation are CSS (main-menu.css); only the click spin runs via rAF.
 */

/** Fixed twist per letter (degrees), taken from the draft: ((i*37)%11-5)*0.7. */
export const letterTilt = (i: number): number => Math.round(((i * 37) % 11 - 5) * 0.7 * 10) / 10;

/** Ball panels and seams (viewBox 100×100, clip path #wb-logo-clip). Also the source for favicon and app icon (scripts/gen-seo-assets.mjs). */
export const BALL_PANELS = `<circle cx="50" cy="50" r="44" fill="#fff"/>
  <g clip-path="url(#wb-logo-clip)">
   <path d="M50 6 Q36 46 2 62 L0 0Z" fill="#ffd21f"/>
   <path d="M14 30Q50 25 86 28Q64.9 44.9 62.6 74.0Q48.9 38.1 14 30Z" fill="#2f8cff"/>
   <path d="M86 28 Q60 50 62 96 L100 100 100 0Z" fill="#ffd21f"/>
   <g fill="none" stroke="#1d2340" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M50 6 Q36 46 6 62"/><path d="M14 30Q44.9 38.1 62.6 74.0"/><path d="M86 28 Q60 50 62 93"/><path d="M14 30Q50 25 86 28"/>
   </g>
  </g>`;

/** Gloss and outer outline; they lie over the panels and do not rotate. */
export const BALL_TOP = `<circle cx="50" cy="50" r="44" fill="url(#wb-logo-shine)"/><circle cx="50" cy="50" r="44" fill="none" stroke="#1d2340" stroke-width="7"/>`;

/** Clip path and gloss gradient that BALL_PANELS and BALL_TOP reference. */
export const BALL_DEFS = `<clipPath id="wb-logo-clip"><circle cx="50" cy="50" r="44"/></clipPath>
  <radialGradient id="wb-logo-shine" cx="35%" cy="30%" r="70%"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></radialGradient>`;

/** Ball markup; `id` and `defs` make element and clip/gradient ids unique when the ball is in the DOM a second time (404 view). */
export function ballHtml(id = 'm-logo-ball', defs = 'wb-logo'): string {
  const html = `<span class="logo-ball" id="${id}" aria-hidden="true"><span class="spin"><svg class="core" viewBox="0 0 100 100" focusable="false">
  <defs>${BALL_DEFS}</defs>
  ${BALL_PANELS}</svg></span><svg class="top" viewBox="0 0 100 100" focusable="false">
  ${BALL_TOP}</svg></span>`;
  return defs === 'wb-logo' ? html : html.replaceAll('wb-logo-', `${defs}-`);
}
const BALL = ballHtml();

/** One logo word; ● stands for the ball. Classes w1 (yellow) / w2 (white). */
export function logoWord(text: string, cls: string, ball = BALL): string {
  const parts = [...text].map((ch, i) => {
    if (ch === '●') return ball;
    return `<span class="L" data-t="${ch}" style="--r:${letterTilt(i)}deg;--d:${(i * -0.3).toFixed(1)}s">${ch}</span>`;
  });
  return `<span class="w ${cls}" aria-hidden="true">${parts.join('')}</span>`;
}

/** Logo markup; the name is in the aria-label for screen readers. */
export const LOGO_HTML = `<div class="logo fly" role="img" aria-label="Wobble Beach">${logoWord('W●BBLE', 'w1')}${logoWord('BEACH', 'w2')}</div>`;

/** Second logo in the DOM (onboarding start): its own ball and clip ids so the menu logo keeps its own. */
export function logoHtml(ballId: string, defs: string): string {
  const ball = ballHtml(ballId, defs);
  return `<div class="logo fly" role="img" aria-label="Wobble Beach">${logoWord('W●BBLE', 'w1', ball)}${logoWord('BEACH', 'w2', ball)}</div>`;
}

/** Clicks on the ball in one menu visit that trigger the hidden achievement. */
export const LOGO_CLICK_GOAL = 12;

/** Counts hits and reports reaching `goal` exactly once; `reset` starts a new visit. */
export function createClickCounter(goal: number, onReach: () => void): { hit(): void; reset(): void } {
  let n = 0;
  return {
    hit() { if (++n === goal) onReach(); },
    reset() { n = 0; },
  };
}

/** Spin physics of the click gimmick: each kick adds speed, friction slows it exponentially. */
export const SPIN = { kick: 540, max: 5400, friction: 0.9, stop: 5 } as const;
export function spinStep(vel: number, dt: number): number {
  const v = vel * Math.exp(-dt * SPIN.friction);
  return v < SPIN.stop ? 0 : v;
}
export const kickSpin = (vel: number): number => Math.min(vel + SPIN.kick, SPIN.max);

/**
 * Click/tap on the ball: more spin per click, a short pop. The loop runs only while there is spin.
 * `onKick` runs on every tap (sound), `onRelease` once on the first release (touch counts as a gesture only then,
 * e.g. to unlock audio). Both are passed in because scripts/gen-seo-assets.mjs loads this file in Node without audio modules.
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
    e.stopPropagation();   // no scene effect (input/pointer.ts) for the ball click
    vel = kickSpin(vel); pop = 1;
    onKick?.();
    if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); }
  });
  if (onRelease) ball.addEventListener('pointerup', onRelease, { once: true });
}
