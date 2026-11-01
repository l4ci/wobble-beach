// Prints the pinned table of tests/unit/sim/math.test.ts: sin(x) from 300-bit fixed-point BigInt arithmetic,
// independent of any Math function and of src/sim/math.ts. Run: node tests/unit/sim/gen-sin-reference.mjs
const BITS = 300n, GUARD = 64n, WORK = BITS + GUARD;
const PI_BITS = WORK + 1200n;   // |x| < 2^1024: the reduction consumes up to 1024 more bits of pi

/** arctan(1/k) * 2^prec */
function atanInv(k, prec) {
  const one = 1n << prec, k2 = k * k;
  let term = one / k, sum = 0n;
  for (let n = 1n; term !== 0n; n += 2n) {
    sum += (n & 3n) === 1n ? term / n : -(term / n);
    term /= k2;
  }
  return sum;
}
const PI = 4n * (4n * atanInv(5n, PI_BITS + 32n) - atanInv(239n, PI_BITS + 32n)) >> 32n;

const view = new DataView(new ArrayBuffer(8));
function bits(x) { view.setFloat64(0, x); return view.getBigUint64(0); }
const hex = b => `0x${b.toString(16).padStart(16, '0')}`;

/** x exactly, as { mant, exp }: |x| = mant * 2^exp */
function decompose(x) {
  const b = bits(Math.abs(x)), e = (b >> 52n) & 0x7ffn, f = b & 0xfffffffffffffn;
  return e === 0n ? { mant: f, exp: -1074n } : { mant: f | (1n << 52n), exp: e - 1075n };
}

/** sin(|x|) * 2^WORK */
function sinFixed(x) {
  const { mant, exp } = decompose(x);
  const shift = PI_BITS + exp;
  let t = shift >= 0n ? mant << shift : mant >> -shift;   // |x| * 2^PI_BITS
  const twoPi = 2n * PI;
  t %= twoPi;
  let neg = false;
  if (t > PI) { t -= PI; neg = true; }
  if (2n * t > PI) t = PI - t;
  const a = t >> (PI_BITS - WORK);
  const a2 = (a * a) >> WORK;
  let term = a, sum = 0n;
  for (let n = 1n; term !== 0n; n += 2n) {
    sum += term;
    term = -((term * a2) >> WORK) / ((n + 1n) * (n + 2n));
  }
  return neg ? -sum : sum;
}

/** Nearest double to v * 2^-WORK (v != 0). */
function toDouble(v) {
  const neg = v < 0n, m = neg ? -v : v;
  const len = BigInt(m.toString(2).length);
  const drop = len - 53n;
  let q = drop > 0n ? m >> drop : m << -drop;
  if (drop > 0n && (m >> (drop - 1n)) & 1n) q += 1n;
  const r = Number(q) * 2 ** Number(drop - WORK);
  return neg ? -r : r;
}

function referenceSin(x) {
  if (x === 0 || Math.abs(x) < 2 ** -200) return x;   // the Taylor term vanishes below the working precision
  const v = sinFixed(x);
  return x < 0 ? -toDouble(v) : toDouble(v);
}

const XS = [
  // the issue's pins and the first engine divergences of spike deterministic-math-parity
  6.9, 9.9, 35.1, -35.1, 41.5, 1e6, 2 ** 20, -3.0,
  // hover angles frame*0.1
  0.1, 0.2, 2.5, 7, 100.1, 1000.3, 8230000.1,
  // |x| <= pi/4, tiny, signs
  1e-300, -1e-300, 2 ** -27, 2 ** -26, 1e-5, -1e-5, 0.5, 0.78, -0.78,
  // n = +-1 and the near-pi/2 branch
  1, -1, 2, -2, 1.5707963267948966, -1.5707963267948966, 1.5707963267948968,
  // medium range, near multiples of pi/2 (cancellation, 2nd and 3rd iteration)
  3, 3.141592653589793, 4.71238898038469, 6.283185307179586, -6.283185307179586, 7.853981633974483,
  10, 25.132741228718345, 50, 100, -100, 355, 710, 1000, 12345.678, 22, 103993, 823549.6,
  // past the medium range: __kernel_rem_pio2
  823550, 843314.857, -1e6, 1e7, 2 ** 30, 1e15, 2 ** 53, 1e22, -1e22, 1e100, 1e200, 1e300,
  1.7976931348623157e308, -1.7976931348623157e308, 6381956970095103 * 2 ** 797,
];

if (XS.length !== 64) throw new Error(`need 64 pins, have ${XS.length}`);
for (const x of XS) console.log(`  ['${hex(bits(x))}', '${hex(bits(referenceSin(x)))}'], // ${x}`);
