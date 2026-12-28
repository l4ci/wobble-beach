import { GROUND } from '../config/constants';
import { HEAD_EDGE, HEAD_JUMP } from '../config/tower';
import { wobble } from './blob';
import type { SimEvent } from './events';
import { STAND } from './moves-port';
import { mateOf, sideOf, sizeOf, whoOf } from './side';
import type { MoveBody, TowerSim } from './tower-port';
import type { BlobState, Control, InputFrame, MatchConfig, MatchState, PerPlace, Place } from './types';

/** Towers of a team match (#3000): one teammate stands on the other. Any change of behaviour here changes recorded team matches. */

const PLACES = [0, 1, 2, 3] as const;

function reset(b: BlobState): void { b.tw = { on: 0, hold: 0 }; }

/** y of the top of the head at `place` in its current shape. */
function headOf(m: MatchState, place: Place, cfg: MatchConfig): number {
  const b = m.blobs[place]!, s = cfg.moves?.shape(b) ?? STAND;
  return b.y - sizeOf(cfg, sideOf(place)) * Math.max(s.upY + s.upR, s.lowY + s.lowR);
}

function carry(m: MatchState, place: Place, dx: number): void {
  const up = mateOf(m, place);
  if (up?.tw?.on) up.x += dx;
}

/** Whether `b`, a person in the air, came down on the head of `low` in this tick; a bot passes through. The head may have moved up or down meanwhile. */
const lands = (b: BlobState, fromY: number, low: BlobState, topBefore: number, top: number): boolean =>
  !b.onGround && b.vy > 0 && fromY <= topBefore && b.y >= top
  && low.onGround && !low.tw!.on && !low.mv?.diveT && !low.mv?.rec && Math.abs(b.x - low.x) <= HEAD_EDGE;

function move(m: MatchState, cfg: MatchConfig, inputs: Readonly<PerPlace<InputFrame>>, out: SimEvent[], body: MoveBody): void {
  const { blobs } = m, from = blobs.map(b => b.y), tops = PLACES.map(p => headOf(m, p, cfg)), stood = blobs.map(b => !!b.tw!.on);
  // The carriers move first, so the ones on top are carried in the same tick.
  for (const p of PLACES) if (!stood[p]) {
    const b = blobs[p]!, x = b.x, loaded = stood[p ^ 2];
    body(p, GROUND, loaded ? (ctl): Control => ({ ...ctl, jump: false }) : undefined);
    if (loaded) carry(m, p, b.x - x);
  }
  for (const p of PLACES) if (stood[p]) {
    // A held jump repeats at every landing on the sand; on a head it needs a new press, else nobody could stay there.
    const b = blobs[p]!, press = inputs[p]!.jumpPressed || !!b.mv?.press;
    b.y = headOf(m, (p ^ 2) as Place, cfg);
    body(p, b.y, ctl => ({ ...ctl, jump: ctl.jump && press, lift: HEAD_JUMP }));
  }
  for (const p of PLACES) {
    const b = blobs[p]!, low = mateOf(m, p)!, tw = b.tw!, top = headOf(m, (p ^ 2) as Place, cfg);
    if (tw.on) {
      if (b.onGround && Math.abs(b.x - low.x) <= HEAD_EDGE) continue;
      b.onGround = false;
      tw.on = low.tw!.hold = 0;
    } else if (!cfg.isBot[p] && lands(b, from[p]!, low, tops[p ^ 2]!, top)) {
      b.y = top; b.vy = 0; b.onGround = true; b.cos.landT = m.frame;
      tw.on = 1; low.tw!.hold = !cfg.isBot[p ^ 2] && low.mv && low.mv.low > 0.5 ? 1 : 0;   // a bot stands up: it goes on playing
      wobble(b, 0.225); wobble(low, 0.2);
      out.push({ kind: 'land', ...whoOf(p), x: b.x });
    }
  }
}

export const TOWER: TowerSim = { reset, move, carry };
