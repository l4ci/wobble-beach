import { equal, IDLE } from '../sim/input-frame';
import type { InputFrame } from '../sim/types';
import type { Channel } from './channel';
import type { InputRun, NetMsg } from './protocol';

/** Longest wait of an unchanged frame, in ticks per message. Each tick of it uses up one tick of the other side's prediction limit. */
export const QUIET_TICKS = 3;
/** The same while the other side is close to its prediction limit. */
export const HURRY_TICKS = 2;
/** How long one tick close to the limit keeps asking the other side to hurry. */
const HURRY_FOR = 120;
/** Messages a tick earns, so constant change goes out every second tick, and the most that quiet play saves up. */
const CREDIT_PER_TICK = 0.5, CREDIT_MAX = 3;

type Input = Extract<NetMsg, { t: 'input' }>;
type Checkpoint = Extract<NetMsg, { t: 'checksum' }>;

/** The messages of one tick each that a wire message stands for, in the order they were sent. Any other message stays as it is. */
export function unpack(msg: NetMsg): NetMsg[] {
  if (msg.t !== 'inputs') return [msg];
  let tick = msg.tick;
  const out: NetMsg[] = msg.runs.flatMap(({ n = 1, frame }) => Array.from({ length: n }, () => ({ t: 'input' as const, tick: tick++, frame })));
  if (msg.checkpoint) out.push({ t: 'checksum', ...msg.checkpoint });
  return out;
}

export interface InputBatch {
  /** Sends the waiting frames and checkpoint now. For a side that stops sampling: nothing later would push them out. */
  flush(): void;
}

/**
 * Packs the `input` and `checksum` messages of a running match into fewer `inputs` messages (#2890), and unpacks them on
 * arrival, so everything above this line sees one message per tick. A frame the other side would predict wrong goes out
 * at once while there is credit; a frame it predicts right waits for the next message, at most `QUIET_TICKS` ticks.
 * Every other message first sends what waits, so its place in the order stays. Pings pass by: they are bound to no tick.
 */
export function batchInputs<C extends Channel>(line: C, nearLimit: () => boolean = () => false): C & InputBatch {
  let waiting: Input[] = [], checkpoint: Checkpoint | null = null;
  let last: InputFrame = IDLE, credit = 1, hurryUntil = 0, peerHurries = false;

  function flush(): void {
    const first = waiting[0], sum = checkpoint;
    if (first) {
      const runs: InputRun[] = [];
      for (const { frame } of waiting) {
        const run = runs.at(-1);
        if (run && equal(run.frame, frame)) run.n = (run.n ?? 1) + 1; else runs.push({ frame });
      }
      last = waiting.at(-1)!.frame;
      waiting = []; checkpoint = null;
      line.send({ t: 'inputs', tick: first.tick, runs, ...(sum ? { checkpoint: { tick: sum.tick, sum: sum.sum, inputs: sum.inputs } } : {}),
        ...(first.tick < hurryUntil ? { hurry: true as const } : {}) });
    } else if (sum) { checkpoint = null; line.send(sum); }
  }

  function add(msg: Input): void {
    if (waiting.length && waiting.at(-1)!.tick + 1 !== msg.tick) flush();
    waiting.push(msg);
    if (nearLimit()) hurryUntil = msg.tick + HURRY_FOR;
    credit = Math.min(CREDIT_MAX, credit + CREDIT_PER_TICK);
    // What `predictedInputsFor` assumes on the other side: the last frame it has, without its jump edge.
    const surprise = waiting.some(w => !equal(w.frame, { ...last, jumpPressed: false }));
    if (waiting.length < (peerHurries ? HURRY_TICKS : QUIET_TICKS) && !(surprise && credit >= 1)) return;
    credit = Math.max(0, credit - 1);
    flush();
  }

  return {
    ...line, flush,
    send(msg) {
      if (msg.t === 'input') add(msg);
      else if (msg.t === 'checksum') { if (checkpoint) flush(); checkpoint = msg; }
      else {
        if (msg.t !== 'netPing' && msg.t !== 'netPong') flush();
        line.send(msg);
      }
    },
    onMessage: cb => line.onMessage(msg => {
      if (msg.t === 'inputs') peerHurries = msg.hurry === true;
      for (const m of unpack(msg)) cb(m);
    }),
  };
}
