import { BLOB_R_UP, BLOB_UP_Y, GROUND, NET_X } from '../config/constants';
import { predict } from './predict';
import type { Rng } from './rng';
import { difficultyOf, opp } from './side';
import type { BotPlan, Control, MatchConfig, MatchState, Side } from './types';

// Bot-Persönlichkeit: Schlagplan pro Ballwechsel (Abstand zum Ball bestimmt den Winkel)
const PLAN_OFF: Record<BotPlan, number> = { flat: 22, lob: 9, wall: 36 };
const PLANS: readonly BotPlan[] = ['flat', 'flat', 'flat', 'lob', 'wall'];

export function pickPlan(m: MatchState, idx: Side, rng: Rng): void { m.bots[idx].plan = PLANS[Math.floor(rng.next() * 5)] ?? 'flat'; }  // Index ist durch floor(<1 * 5) immer gültig; Fallback nur fürs Typsystem

// Rubber-Banding: Bot wird bei Rückstand etwas besser, bei Vorsprung etwas schlechter
export function rubber(m: MatchState, idx: Side): number { const d = m.score[idx] - m.score[opp(idx)]; return Math.max(0.5, Math.min(1.8, 1 + 0.12 * d)); }

export function botControl(m: MatchState, idx: Side, cfg: MatchConfig, rng: Rng): Control {
  const d = difficultyOf(cfg), b = m.blobs[idx], bt = m.bots[idx], ball = m.ball, BALL_R = cfg.ballR;
  const sg = idx === 0 ? -1 : 1;              // Seite: -1 = links, +1 = rechts
  const ctl = { left: false, right: false, jump: false, jumpHold: false, speed: d.speed };
  if (m.phase !== 'play' && m.phase !== 'serve') return ctl;

  const onMySide = (x: number) => sg > 0 ? x > NET_X : x < NET_X;
  if ((m.frame + idx * 3) % d.react === 0) {
    const p = predict(m, cfg, GROUND - BLOB_UP_Y - BLOB_R_UP - BALL_R + 10);
    const comingToMe = (sg > 0 ? p.x > NET_X + 20 : p.x < NET_X - 20) || (onMySide(ball.x) && ball.vx * sg <= 0 && onMySide(p.x));
    if (comingToMe) {
      // Auf der netzabgewandten Seite des Balls stehen, damit der Schlag zum Gegner geht
      let off = PLAN_OFF[bt.plan];
      if (Math.abs(p.x - NET_X) < 90) off = 34;   // nah am Netz: steiler drüber
      bt.target = p.x + sg * off + bt.noise;
    } else {
      bt.target = idx === 0 ? 180 : 620;
    }
  }
  const dx = bt.target - b.x;
  if (Math.abs(dx) > 4) { if (dx < 0) ctl.left = true; else ctl.right = true; }

  // Springen, wenn der Ball in Reichweite von oben kommt
  const bx = ball.x - b.x, by = ball.y - (b.y - BLOB_UP_Y);
  if (onMySide(ball.x) && ball.vy > -2 && Math.abs(bx) < 70 && by < -40 && by > -230 && b.onGround) {
    const jp = d.jumpP * Math.max(0.7, Math.min(1.15, 1 - 0.03 * (m.score[idx] - m.score[opp(idx)])));
    if (bt.hitCd <= 0 && rng.next() < jp) { ctl.jump = true; bt.hitCd = 25; }
  }
  if (!b.onGround && b.vy < 0) ctl.jumpHold = true;
  if (bt.hitCd > 0) bt.hitCd--;
  return ctl;
}
