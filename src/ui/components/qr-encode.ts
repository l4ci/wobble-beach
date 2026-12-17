/**
 * QR Code encoder (ISO/IEC 18004), written for the room and invite links (#2586): byte mode, error correction level M,
 * versions 1 to 10 (up to 213 bytes). Pure: text in, module matrix out, no DOM. The link never leaves the browser.
 */

/** Dark modules of a symbol, `rows[y][x]`; the quiet zone is not part of it. */
export interface QrMatrix { readonly size: number; readonly rows: readonly (readonly boolean[])[] }

/** Level M per version: error correction codewords per block, then `[blocks, data codewords per block]` groups. */
const LEVEL_M: readonly { ec: number; groups: readonly (readonly [number, number])[] }[] = [
  { ec: 10, groups: [[1, 16]] },
  { ec: 16, groups: [[1, 28]] },
  { ec: 26, groups: [[1, 44]] },
  { ec: 18, groups: [[2, 32]] },
  { ec: 24, groups: [[2, 43]] },
  { ec: 16, groups: [[4, 27]] },
  { ec: 18, groups: [[4, 31]] },
  { ec: 22, groups: [[2, 38], [2, 39]] },
  { ec: 22, groups: [[3, 36], [2, 37]] },
  { ec: 26, groups: [[4, 43], [1, 44]] },
];

/** Alignment pattern centres per version (index 0 = version 1). */
const ALIGNMENT: readonly (readonly number[])[] = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

const dataCodewords = (version: number): number => LEVEL_M[version - 1].groups.reduce((n, [blocks, len]) => n + blocks * len, 0);
const countBits = (version: number): number => (version < 10 ? 8 : 16);

/** How many bytes fit into `version` in byte mode at level M. */
export const qrByteCapacity = (version: number): number => Math.floor((dataCodewords(version) * 8 - 4 - countBits(version)) / 8);
export const QR_MAX_VERSION = LEVEL_M.length;
/** The longest text the encoder takes, in UTF-8 bytes. */
export const QR_MAX_BYTES = qrByteCapacity(QR_MAX_VERSION);

// GF(256) with the QR polynomial x^8 + x^4 + x^3 + x^2 + 1.
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const mul = (a: number, b: number): number => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);

/** Reed-Solomon remainder of `data` for `degree` error correction codewords. */
function reedSolomon(data: readonly number[], degree: number): number[] {
  const gen = new Array<number>(degree).fill(0);
  gen[degree - 1] = 1;
  for (let i = 0, root = 1; i < degree; i++) {
    for (let j = 0; j < degree; j++) gen[j] = mul(gen[j], root) ^ (j + 1 < degree ? gen[j + 1] : 0);
    root = mul(root, 2);
  }
  const rest = new Array<number>(degree).fill(0);
  for (const b of data) {
    const factor = b ^ rest.shift()!;
    rest.push(0);
    for (let i = 0; i < degree; i++) rest[i] ^= mul(gen[i], factor);
  }
  return rest;
}

/** Data codewords of `bytes` (mode, count, text, terminator, padding), then split in blocks with their error correction, interleaved. */
function codewords(bytes: Uint8Array, version: number): number[] {
  const bits: number[] = [];
  const put = (value: number, n: number): void => { for (let i = n - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
  put(0b0100, 4);
  put(bytes.length, countBits(version));
  for (const b of bytes) put(b, 8);
  const capacity = dataCodewords(version) * 8;
  put(0, Math.min(4, capacity - bits.length));
  put(0, (8 - bits.length % 8) % 8);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; data.length < dataCodewords(version); pad ^= 0xec ^ 0x11) data.push(pad);

  const { ec, groups } = LEVEL_M[version - 1];
  const blocks: { data: number[]; ec: number[] }[] = [];
  let at = 0;
  for (const [count, len] of groups) {
    for (let i = 0; i < count; i++, at += len) { const d = data.slice(at, at + len); blocks.push({ data: d, ec: reedSolomon(d, ec) }); }
  }
  const out: number[] = [];
  const longest = Math.max(...groups.map(g => g[1]));
  for (let i = 0; i < longest; i++) for (const b of blocks) if (i < b.data.length) out.push(b.data[i]);
  for (let i = 0; i < ec; i++) for (const b of blocks) out.push(b.ec[i]);
  return out;
}

const MASKS: readonly ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  x => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
  (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0,
  (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0,
];

/** Penalty of a masked symbol: runs, 2x2 blocks, finder-like patterns, dark balance (ISO 18004 section 7.8.3). */
function penalty(m: readonly (readonly boolean[])[]): number {
  const n = m.length;
  let score = 0;
  const line = (at: (i: number) => boolean): void => {
    let run = 1;
    for (let i = 1; i < n; i++) {
      if (at(i) === at(i - 1)) { run++; if (run === 5) score += 3; else if (run > 5) score++; } else run = 1;
    }
    // 1:1:3:1:1 finder-like pattern with four light modules on one side; beyond the symbol edge the quiet zone is light.
    const finder = [true, false, true, true, true, false, true];
    const light = (from: number): boolean => { for (let k = from; k < from + 4; k++) if (k >= 0 && k < n && at(k)) return false; return true; };
    for (let i = 0; i + 7 <= n; i++) {
      if (finder.every((v, k) => at(i + k) === v) && (light(i - 4) || light(i + 7))) score += 40;
    }
  };
  for (let y = 0; y < n; y++) line(i => m[y][i]);
  for (let x = 0; x < n; x++) line(i => m[i][x]);
  let dark = 0;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (m[y][x]) dark++;
      if (x + 1 < n && y + 1 < n && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) score += 3;
    }
  }
  const total = n * n;
  score += Math.floor(Math.abs(dark * 100 / total - 50) / 5) * 10;
  return score;
}

/** Format information (level M, `mask`): 5 data bits, BCH(15,5), XOR mask. */
function formatBits(mask: number): number {
  let rem = mask;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((mask << 10) | rem) ^ 0x5412;
}

/** Version information (versions 7 and up): 6 bits, BCH(18,6). */
function versionBits(version: number): number {
  let rem = version;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  return (version << 12) | rem;
}

/** Encodes `text` (as UTF-8 bytes) at level M in the smallest version; `forceMask` (0 to 7) skips the mask choice, for tests. Throws a `RangeError` above `QR_MAX_BYTES` bytes. */
export function encodeQr(text: string, forceMask?: number): QrMatrix {
  const bytes = new TextEncoder().encode(text);
  let version = 1;
  while (version <= QR_MAX_VERSION && bytes.length > qrByteCapacity(version)) version++;
  if (version > QR_MAX_VERSION) throw new RangeError(`QR text of ${bytes.length} bytes exceeds ${QR_MAX_BYTES}`);
  const size = version * 4 + 17;
  const modules = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const fixed = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const set = (x: number, y: number, dark: boolean): void => { modules[y][x] = dark; fixed[y][x] = true; };

  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const finder = (cx: number, cy: number): void => {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy, dist = Math.max(Math.abs(dx), Math.abs(dy));
      if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, dist !== 2 && dist !== 4);
    }
  };
  finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
  const centres = ALIGNMENT[version - 1], last = centres.length - 1;
  centres.forEach((cy, i) => centres.forEach((cx, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  const formatAreas = (mask: number): void => {
    const f = formatBits(mask), bit = (i: number): boolean => ((f >>> i) & 1) !== 0;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  formatAreas(0);
  if (version >= 7) {
    const v = versionBits(version);
    for (let i = 0; i < 18; i++) {
      const dark = ((v >>> i) & 1) !== 0, a = size - 11 + i % 3, b = Math.floor(i / 3);
      set(a, b, dark); set(b, a, dark);
    }
  }

  const data = codewords(bytes, version);
  let bit = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
        if (!fixed[y][x] && bit < data.length * 8) { modules[y][x] = ((data[bit >>> 3] >>> (7 - (bit & 7))) & 1) !== 0; bit++; }
      }
    }
  }

  let best: boolean[][] | null = null, bestScore = Infinity;
  for (let mask = forceMask ?? 0; mask < (forceMask === undefined ? 8 : forceMask + 1); mask++) {
    const masked = modules.map((row, y) => row.map((v, x) => (fixed[y][x] ? v : v !== MASKS[mask](x, y))));
    const saved = modules.map(row => row.slice());
    for (let y = 0; y < size; y++) modules[y] = masked[y];
    formatAreas(mask);
    const score = penalty(modules);
    if (score < bestScore) { bestScore = score; best = modules.map(row => row.slice()); }
    for (let y = 0; y < size; y++) modules[y] = saved[y];
  }
  return { size, rows: best! };
}
