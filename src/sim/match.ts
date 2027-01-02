import { GROUND, MAX_FALL } from '../config/constants';
import { clearMoves } from './moves-port';
import { ballG, updateBall } from './ball';
import { mkBlob, updateBlob } from './blob';
import { botControl, botProfileOf, pickPlan, rubber } from './bot';
import { blobBallCollision } from './collision';
import type { SimEvent } from './events';
import { STAND } from './moves-port';
import { clearTower, type MoveBody } from './tower-port';
import type { Rng } from './rng';
import { hypot, sin } from './math';
import { catchUpFactor, netXOf, runOf, serverOf, sideOf, sizeOf, widthOf } from './side';
import type { BlobState, Control, InputFrame, MatchConfig, MatchState, PerPlace, Place, Side } from './types';
import { SIM_VERSION } from './version';

export function newMatchState(colors: [[string, string], [string, string]], names: [string, string]): MatchState {
  return {
    phase: 'menu', frame: 0, timer: 0, countdownN: 0,
    score: [0, 0], sets: [0, 0], setScores: [], touches: [0, 0], server: 0, hitStop: 0,
    blobs: [mkBlob(200, colors[0][0], colors[0][1], names[0]), mkBlob(600, colors[1][0], colors[1][1], names[1])],
    ball: { x: 200, y: 200, vx: 0, vy: 0, ang: 0, lastHitBy: -1, grounded: false },
    bots: [{ target: 180, noise: 0, hitCd: 0, plan: 'flat', idleT: 0, wig: 0, waiting: false }, { target: 620, noise: 0, hitCd: 0, plan: 'flat', idleT: 0, wig: 0, waiting: false }],
    stats: { longest: 0, rally: 0, smashes: [0, 0], faults: [0, 0], touches: [0, 0] },
    maxDeficit: [0, 0], playSeconds: 0, autoRestart: 0, trail: [], clock: 0,
  };
}

/** Two places, or four in a team match (#3000). A teammate that joins looks like the first of its side. */
function setPlaces(m: MatchState, cfg: MatchConfig): void {
  if (!cfg.team) { m.blobs.length = m.bots.length = 2; return; }
  for (const i of [0, 1] as const) {
    const b = m.blobs[i];
    m.blobs[i + 2] ??= mkBlob(b.x, b.color, b.light, b.name);
    m.bots[i + 2] ??= { ...m.bots[i] };
  }
}

/** Where the server and the teammate stand at the serve of a team match, as shares of their half from the wall. */
const SERVE_AT = 0.35, MATE_AT = 0.72;

export function resetPositions(m: MatchState, cfg: MatchConfig, rng: Rng): void {
  setPlaces(m, cfg);
  const { blobs, ball } = m;
  blobs[0].x = 200; blobs[1].x = 600;
  const server = serverOf(m);
  if (cfg.team) blobs.forEach((b, p) => {
    const x = netXOf(cfg) * ((p >> 1) === (server >> 1) ? SERVE_AT : MATE_AT);
    b.x = p & 1 ? widthOf(cfg) - x : x;
  });
  for (const b of blobs) { b.y = GROUND; b.vx = 0; b.vy = 0; b.onGround = true; b.cd = 0; if (cfg.moves) cfg.moves.reset(b); else clearMoves(b); if (cfg.team) cfg.team.tower.reset(b); else clearTower(b); }
  ball.x = blobs[server]!.x;
  ball.y = 200; ball.vx = 0; ball.vy = 0; ball.lastHitBy = -1; ball.grounded = false;
  m.touches = [0, 0];
  m.bots.forEach((bot, p) => { const i = p as Place; bot.noise = (rng.next() - 0.5) * 2 * botProfileOf(cfg, i).err * rubber(m, sideOf(i)); pickPlan(m, i, cfg, rng); });
  m.stats.rally = 0; m.trail.length = 0; m.hitStop = 0;
}

/** MatchState part of legacy `newGame()` (host does applyCustomRules, colours, ball style, messages, zoomFx). */
export function restartMatch(m: MatchState, cfg: MatchConfig, rng: Rng): void {
  const [left, right] = runOf(cfg).start;
  m.score = [left, right]; m.sets = [0, 0]; m.setScores = []; m.server = 0;
  m.stats.longest = 0; m.stats.smashes = [0, 0]; m.stats.faults = [0, 0]; m.stats.touches = [0, 0];
  if (cfg.team) m.stats.places = { touches: [0, 0, 0, 0], smashes: [0, 0, 0, 0] }; else delete m.stats.places;
  for (const b of m.blobs) { b.cos.shrinkT = 0; }
  resetPositions(m, cfg, rng);
  m.maxDeficit = [0, 0]; m.playSeconds = 0; m.clock = 0;
  m.phase = 'countdown'; m.timer = 0; m.countdownN = 3;
}

/** Legacy `ctlFrom` (step-local). The `jumpPressed` edge is reset where it is sampled (`input/sample.ts`). Deliberate deviation: a held `jump` jumps again on every landing (auto-repeat, #128). */
export function controlFrom(inp: InputFrame, b: BlobState): Control {
  let axis = inp.axis;
  if (inp.left) axis = -1; else if (inp.right) axis = 1;
  else if (inp.dragX !== null) { const d = inp.dragX - b.x; axis = Math.abs(d) < 3 ? 0 : Math.max(-1, Math.min(1, d / 14)); }   // mouse: the figure follows the cursor
  return { axis, jump: inp.jumpPressed || inp.jump, jumpHold: inp.jump, speed: 1 };
}

/** `ctl` with the catch-up handicap of side `idx` (#1696). */
function caughtUp(m: MatchState, idx: Side, cfg: MatchConfig, ctl: Control): Control {
  const k = cfg.catchUp ? catchUpFactor(m.score, idx) : 1;
  return k === 1 ? ctl : { ...ctl, speed: ctl.speed * k };
}

/** One 60 Hz tick of the match (legacy `step()` minus decor). Returns the side effects to perform, in order. `drive` replaces the bot controller (strength measurement only). `inputs` has one frame per place. */
export function stepMatch(m: MatchState, cfg: MatchConfig, inputs: Readonly<PerPlace<InputFrame>>, rng: Rng, drive: typeof botControl = botControl): SimEvent[] {
  m.frame++;
  if (m.phase === 'menu' || m.phase === 'paused' || m.phase === 'tourney') return [];
  const out: SimEvent[] = [];
  const { blobs, ball } = m, BALL_R = cfg.ballR;
  const legacyCountdown = (cfg.simVersion ?? SIM_VERSION) < 5;

  if (m.hitStop > 0) { cfg.moves?.latch(m, cfg, inputs); m.hitStop--; return out; }   // hit-stop: short freeze on smashes
  if ((m.phase === 'countdown' && legacyCountdown) || m.phase === 'serve' || m.phase === 'play' || m.phase === 'point' || m.phase === 'setend') {
    const body: MoveBody = (i, floor, ask) => {
      const b = blobs[i]!, side = sideOf(i), input = inputs[i]!;
      const ctl = caughtUp(m, side, cfg, cfg.isBot[i] ? drive(m, i, cfg, rng) : controlFrom(input, b));
      const next = cfg.moves ? cfg.moves.control(m, i, cfg, ctl, input, rng, out) : ctl;
      updateBlob(b, i, ask ? ask(next) : next, cfg, m.frame, out, floor);
    };
    if (cfg.team) cfg.team.tower.move(m, cfg, inputs, out, body);
    else { body(0); body(1); }
  }
  if (m.phase === 'over' && --m.autoRestart <= 0) {
    if (cfg.mode === 'bots') { restartMatch(m, cfg, rng); out.push({ kind: 'matchRestarted' }); }
    else if (cfg.mode === 'tournament') { m.phase = 'tourney'; out.push({ kind: 'tournamentDue' }); }
  }

  if (m.phase === 'countdown') {
    ball.y = 200 + sin(m.frame * 0.1) * 4;
    if (++m.timer >= 60) {
      m.timer = 0; m.countdownN--;
      if (m.countdownN > 0) out.push({ kind: 'countdownTick', n: m.countdownN });
      else {
        m.phase = 'serve'; m.timer = legacyCountdown ? 30 : 45; out.push({ kind: 'serveStart' });
        // As after a point, the serve's first physics/timer tick is the next one.
        // No countdown input (including a jump edge on this tick) is carried over.
        if (!legacyCountdown) return out;
      }
    }
  }
  if (m.phase === 'serve') {
    // the ball floats over the server until the timer runs out –
    // or until a blob touches it, then play starts at once
    ball.y = 200 + sin(m.frame * 0.1) * 4;
    const touching = blobs.some((b, i) => {
      const s = cfg.moves?.shape(b) ?? STAND, k = sizeOf(cfg, sideOf(i as Place));
      return hypot(ball.x - b.x, ball.y - (b.y - s.upY * k)) < s.upR * k + BALL_R ||
        hypot(ball.x - b.x, ball.y - (b.y - s.lowY * k)) < s.lowR * k + BALL_R;
    });
    if (--m.timer <= 0 || touching) { m.phase = 'play'; ball.vy = 0; }
  }
  if (m.phase === 'play') {
    m.playSeconds += 1 / 60;
    if (cfg.timeLimit) m.clock++;
    updateBall(m, cfg, out);
    if (m.phase === 'play') {
      blobBallCollision(m, 0, cfg, rng, out);
      // A touch by blob 0 can end the game (foul on match point); a touch in the game-over tick counts nowhere (#14).
      if ((m.phase as MatchState['phase']) !== 'over') blobBallCollision(m, 1, cfg, rng, out);   // cast: TS keeps the 'play' narrowing across the call
      for (const p of [2, 3] as const) if (blobs[p] && (m.phase as MatchState['phase']) === 'play') blobBallCollision(m, p, cfg, rng, out);
    }
  } else if (m.phase === 'point' || m.phase === 'setend' || m.phase === 'over') {
    // a whistled-dead ball rolls out (also after game end; the players then stand still)
    ball.vy = Math.min(ball.vy + ballG(cfg), MAX_FALL); ball.x += ball.vx * 0.3; ball.y += ball.vy;
    ball.ang += ball.vx * 0.3 / BALL_R;   // rolling: rotation matches the ground movement
    if (ball.y > GROUND - BALL_R) { ball.y = GROUND - BALL_R; ball.vy = Math.abs(ball.vy) < 1 ? 0 : -ball.vy * 0.4; ball.vx *= 0.8; ball.grounded = true; }
    if (ball.x < BALL_R) { ball.x = BALL_R; ball.vx = -ball.vx * 0.6; }
    const W = widthOf(cfg);
    if (ball.x > W - BALL_R) { ball.x = W - BALL_R; ball.vx = -ball.vx * 0.6; }
    if (m.phase === 'over') return out;
    if (--m.timer <= 0) {
      if (m.phase === 'setend') { m.score = [0, 0]; m.clock = 0; out.push({ kind: 'nextSet' }); }
      resetPositions(m, cfg, rng); m.phase = 'serve'; m.timer = 45;
    }
  }
  return out;
}
