import { checksumMatch } from '../../src/sim/checksum';
import { replayMatch, type InputLog } from '../../src/sim/replay';

declare global {
  interface Window { __wbChecksum: (log: InputLog) => number }
}

window.__wbChecksum = log => checksumMatch(replayMatch(log));
