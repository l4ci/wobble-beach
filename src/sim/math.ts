/**
 * The sim's only source of transcendental functions. `Math.sin` and `Math.hypot` differ by 1 ulp between
 * engines, which desyncs a lockstep match. Everything here is built from `+ - * /`, `Math.sqrt`, `Math.floor`,
 * `Math.abs` and bit operations, whose results IEEE 754 and ECMAScript define exactly. The architecture test
 * holds this file to that list.
 *
 * `sin` is a port of Sun fdlibm 5.3 (k_sin.c, k_cos.c, s_sin.c, e_rem_pio2.c, k_rem_pio2.c):
 * Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
 * Developed at SunPro, a Sun Microsystems, Inc. business. Permission to use, copy, modify, and distribute this
 * software is freely granted, provided that this notice is preserved.
 */

const word = new DataView(new ArrayBuffer(8));

function highWord(x: number): number { word.setFloat64(0, x); return word.getInt32(0); }
function lowWord(x: number): number { word.setFloat64(0, x); return word.getUint32(4); }
function fromWords(high: number, low: number): number { word.setInt32(0, high); word.setUint32(4, low); return word.getFloat64(0); }
/** 2^n, for n in the normal exponent range. Replaces fdlibm's `scalbn`, whose arguments here never leave it. */
function pow2(n: number): number { return fromWords((n + 1023) << 20, 0); }

const S1 = -1.66666666666666324348e-01; /* 0xBFC55555, 0x55555549 */
const S2 = 8.33333333332248946124e-03; /* 0x3F811111, 0x1110F8A6 */
const S3 = -1.98412698298579493134e-04; /* 0xBF2A01A0, 0x19C161D5 */
const S4 = 2.75573137070700676789e-06; /* 0x3EC71DE3, 0x57B1FE7D */
const S5 = -2.50507602534068634195e-08; /* 0xBE5AE5E6, 0x8A2B9CEB */
const S6 = 1.58969099521155010221e-10; /* 0x3DE5D93A, 0x5ACFD57C */

/** sin(x + y) for |x| <= pi/4, y the tail of x. `hasTail` picks the formula, as fdlibm's `iy` does: even with y = 0 the two can round apart. */
function kernelSin(x: number, y: number, hasTail: boolean): number {
  if ((highWord(x) & 0x7fffffff) < 0x3e400000) return x;   // |x| < 2^-27
  const z = x * x, v = z * x;
  const r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
  return hasTail ? x - ((z * (0.5 * y - v * r) - y) - v * S1) : x + v * (S1 + z * r);
}

const C1 = 4.16666666666666019037e-02; /* 0x3FA55555, 0x5555554C */
const C2 = -1.38888888888741095749e-03; /* 0xBF56C16C, 0x16C15177 */
const C3 = 2.48015872894767294178e-05; /* 0x3EFA01A0, 0x19CB1590 */
const C4 = -2.75573143513906633035e-07; /* 0xBE927E4F, 0x809C52AD */
const C5 = 2.08757232129817482790e-09; /* 0x3E21EE9E, 0xBDB4B1C4 */
const C6 = -1.13596475577881948265e-11; /* 0xBDA8FAE9, 0xBE8838D4 */

/** cos(x + y) for |x| <= pi/4, y the tail of x. */
function kernelCos(x: number, y: number): number {
  const ix = highWord(x) & 0x7fffffff;
  if (ix < 0x3e400000) return 1;   // |x| < 2^-27
  const z = x * x;
  const r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))));
  if (ix < 0x3fd33333) return 1 - (0.5 * z - (z * r - x * y));   // |x| < 0.3
  const qx = ix > 0x3fe90000 ? 0.28125 : fromWords(ix - 0x00200000, 0);   // x/4, or a constant above 0.78125
  const hz = 0.5 * z - qx, a = 1 - qx;
  return a - (hz - (z * r - x * y));
}

/** 396 hex digits of 2/pi, in 24-bit chunks. */
const TWO_OVER_PI = [
  0xA2F983, 0x6E4E44, 0x1529FC, 0x2757D1, 0xF534DD, 0xC0DB62,
  0x95993C, 0x439041, 0xFE5163, 0xABDEBB, 0xC561B7, 0x246E3A,
  0x424DD2, 0xE00649, 0x2EEA09, 0xD1921C, 0xFE1DEB, 0x1CB129,
  0xA73EE8, 0x8235F5, 0x2EBB44, 0x84E99C, 0x7026B4, 0x5F7E41,
  0x3991D6, 0x398353, 0x39F49C, 0x845F8B, 0xBDF928, 0x3B1FF8,
  0x97FFDE, 0x05980F, 0xEF2F11, 0x8B5A0A, 0x6D1F6D, 0x367ECF,
  0x27CB09, 0xB74F46, 0x3F669E, 0x5FEA2D, 0x7527BA, 0xC7EBE5,
  0xF17B3D, 0x0739F7, 0x8A5292, 0xEA6BFB, 0x5FB11F, 0x8D5D08,
  0x560330, 0x46FC7B, 0x6BABF0, 0xCFBC20, 0x9AF436, 0x1DA9E3,
  0x91615E, 0xE61B08, 0x659985, 0x5F14A0, 0x68408D, 0xFFD880,
  0x4D7327, 0x310606, 0x1556CA, 0x73A8C9, 0x60E27B, 0xC08C6B,
];

/** High words of n*pi/2, n = 1..32: detects cancellation in the medium range. */
const NPIO2_HW = [
  0x3FF921FB, 0x400921FB, 0x4012D97C, 0x401921FB, 0x401F6A7A, 0x4022D97C,
  0x4025FDBB, 0x402921FB, 0x402C463A, 0x402F6A7A, 0x4031475C, 0x4032D97C,
  0x40346B9C, 0x4035FDBB, 0x40378FDB, 0x403921FB, 0x403AB41B, 0x403C463A,
  0x403DD85A, 0x403F6A7A, 0x40407E4C, 0x4041475C, 0x4042106C, 0x4042D97C,
  0x4043A28C, 0x40446B9C, 0x404534AC, 0x4045FDBB, 0x4046C6CB, 0x40478FDB,
  0x404858EB, 0x404921FB,
];

/** pi/2 in 24-bit pieces. */
const PIO2 = [
  1.57079625129699707031e+00, /* 0x3FF921FB, 0x40000000 */
  7.54978941586159635335e-08, /* 0x3E74442D, 0x00000000 */
  5.39030252995776476554e-15, /* 0x3CF84698, 0x80000000 */
  3.28200341580791294123e-22, /* 0x3B78CC51, 0x60000000 */
  1.27065575308067607349e-29, /* 0x39F01B83, 0x80000000 */
];

const TWO24 = 1.67772160000000000000e+07; /* 0x41700000, 0x00000000 */
const TWON24 = 5.96046447753906250000e-08; /* 0x3E700000, 0x00000000 */
const INVPIO2 = 6.36619772367581382433e-01; /* 0x3FE45F30, 0x6DC9C883 */
const PIO2_1 = 1.57079632673412561417e+00; /* 0x3FF921FB, 0x54400000 */
const PIO2_1T = 6.07710050650619224932e-11; /* 0x3DD0B461, 0x1A626331 */
const PIO2_2 = 6.07710050630396597660e-11; /* 0x3DD0B461, 0x1A600000 */
const PIO2_2T = 2.02226624879595063154e-21; /* 0x3BA3198A, 0x2E037073 */
const PIO2_3 = 2.02226624871116645580e-21; /* 0x3BA3198A, 0x2E000000 */
const PIO2_3T = 8.47842766036889956997e-32; /* 0x397B839A, 0x252049C1 */

/** The reduced argument of the last `remPio2`: x = n*pi/2 + reduced0 + reduced1. A return slot, no state between calls. */
let reduced0 = 0, reduced1 = 0;

/** fdlibm `__kernel_rem_pio2` with prec = 2 (jk = jp = 4), for x split into 24-bit chunks `x`. Returns n & 7. */
function kernelRemPio2(x: readonly number[], e0: number): number {
  const jk = 4, jx = x.length - 1;
  const jv = e0 < 3 ? 0 : ((e0 - 3) / 24) | 0;
  let q0 = e0 - 24 * (jv + 1);
  const f = new Float64Array(20), q = new Float64Array(20), fq = new Float64Array(20), iq = new Int32Array(20);

  // f[0..jx+jk] = 2/pi chunks, shifted so f[jx+jk] = TWO_OVER_PI[jv+jk]
  for (let i = 0, j = jv - jx; i <= jx + jk; i++, j++) f[i] = j < 0 ? 0 : TWO_OVER_PI[j]!;
  for (let i = 0; i <= jk; i++) {
    let fw = 0;
    for (let j = 0; j <= jx; j++) fw += x[j]! * f[jx + i - j]!;
    q[i] = fw;
  }

  let jz = jk, z = 0, n = 0, ih = 0;
  for (;;) {   // fdlibm's `goto recompute`
    // distill q[] into iq[] reversingly
    z = q[jz]!;
    for (let i = 0, j = jz; j > 0; i++, j--) {
      const fw = (TWON24 * z) | 0;
      iq[i] = (z - TWO24 * fw) | 0;
      z = q[j - 1]! + fw;
    }

    // compute n
    z *= pow2(q0);
    z -= 8 * Math.floor(z * 0.125);   // trim off integer >= 8
    n = z | 0;
    z -= n;
    ih = 0;
    if (q0 > 0) {   // need iq[jz-1] to determine n
      const i = iq[jz - 1]! >> (24 - q0);
      n += i;
      iq[jz - 1]! -= i << (24 - q0);
      ih = iq[jz - 1]! >> (23 - q0);
    } else if (q0 === 0) ih = iq[jz - 1]! >> 23;
    else if (z >= 0.5) ih = 2;

    if (ih > 0) {   // q > 0.5: compute 1 - q
      n += 1;
      let carry = 0;
      for (let i = 0; i < jz; i++) {
        const j = iq[i]!;
        if (carry === 0) {
          if (j !== 0) { carry = 1; iq[i] = 0x1000000 - j; }
        } else iq[i] = 0xffffff - j;
      }
      if (q0 === 1) iq[jz - 1]! &= 0x7fffff;
      else if (q0 === 2) iq[jz - 1]! &= 0x3fffff;
      if (ih === 2) {
        z = 1 - z;
        if (carry !== 0) z -= pow2(q0);
      }
    }

    // check if recomputation is needed
    if (z !== 0) break;
    let j = 0;
    for (let i = jz - 1; i >= jk; i--) j |= iq[i]!;
    if (j !== 0) break;
    let k = 1;
    while (iq[jk - k] === 0) k++;   // k = no. of terms needed
    for (let i = jz + 1; i <= jz + k; i++) {   // add q[jz+1] to q[jz+k]
      f[jx + i] = TWO_OVER_PI[jv + i]!;
      let fw = 0;
      for (let m = 0; m <= jx; m++) fw += x[m]! * f[jx + i - m]!;
      q[i] = fw;
    }
    jz += k;
  }

  // chop off zero terms, or break z into 24-bit if necessary
  if (z === 0) {
    jz -= 1; q0 -= 24;
    while (iq[jz] === 0) { jz--; q0 -= 24; }
  } else {
    z *= pow2(-q0);
    if (z >= TWO24) {
      const fw = (TWON24 * z) | 0;
      iq[jz] = (z - TWO24 * fw) | 0;
      jz += 1; q0 += 24;
      iq[jz] = fw;
    } else iq[jz] = z | 0;
  }

  // convert integer "bit" chunks to floating-point values
  let fw = pow2(q0);
  for (let i = jz; i >= 0; i--) { q[i] = fw * iq[i]!; fw *= TWON24; }

  // compute PIO2[0..jk] * q[jz..0]
  for (let i = jz; i >= 0; i--) {
    fw = 0;
    for (let k = 0; k <= jk && k <= jz - i; k++) fw += PIO2[k]! * q[i + k]!;
    fq[jz - i] = fw;
  }

  // compress fq[] into the result
  fw = 0;
  for (let i = jz; i >= 0; i--) fw += fq[i]!;
  reduced0 = ih === 0 ? fw : -fw;
  fw = fq[0]! - fw;
  for (let i = 1; i <= jz; i++) fw += fq[i]!;
  reduced1 = ih === 0 ? fw : -fw;
  return n & 7;
}

/** fdlibm `__ieee754_rem_pio2` for finite |x| > pi/4 (the caller filtered the rest). Returns n; sets reduced0, reduced1. */
function remPio2(x: number): number {
  const hx = highWord(x), ix = hx & 0x7fffffff;
  if (ix < 0x4002d97c) {   // |x| < 3pi/4, special case with n = +-1
    const sign = hx > 0 ? 1 : -1;
    let z = x - sign * PIO2_1;
    if (ix !== 0x3ff921fb) {   // 33+53 bit pi is good enough
      reduced0 = z - sign * PIO2_1T;
      reduced1 = (z - reduced0) - sign * PIO2_1T;
    } else {   // near pi/2, use 33+33+53 bit pi
      z -= sign * PIO2_2;
      reduced0 = z - sign * PIO2_2T;
      reduced1 = (z - reduced0) - sign * PIO2_2T;
    }
    return sign;
  }
  let n: number;
  if (ix <= 0x413921fb) {   // |x| ~<= 2^19*(pi/2), medium size
    let t = Math.abs(x);
    n = (t * INVPIO2 + 0.5) | 0;
    const fn = n;
    let r = t - fn * PIO2_1;
    let w = fn * PIO2_1T;   // 1st round good to 85 bit
    reduced0 = r - w;
    if (n >= 32 || ix === NPIO2_HW[n - 1]) {   // possible cancellation
      const j = ix >> 20;
      let i = j - ((highWord(reduced0) >> 20) & 0x7ff);
      if (i > 16) {   // 2nd iteration needed, good to 118
        t = r;
        w = fn * PIO2_2;
        r = t - w;
        w = fn * PIO2_2T - ((t - r) - w);
        reduced0 = r - w;
        i = j - ((highWord(reduced0) >> 20) & 0x7ff);
        if (i > 49) {   // 3rd iteration needed, 151 bits acc: covers all possible cases
          t = r;
          w = fn * PIO2_3;
          r = t - w;
          w = fn * PIO2_3T - ((t - r) - w);
          reduced0 = r - w;
        }
      }
    }
    reduced1 = (r - reduced0) - w;
  } else {   // all other (large) arguments: z = scalbn(|x|, ilogb(x) - 23)
    const e0 = (ix >> 20) - 1046;
    let z = fromWords(ix - (e0 << 20), lowWord(x));
    const tx = [0, 0, 0];
    for (let i = 0; i < 2; i++) { tx[i] = z | 0; z = (z - tx[i]!) * TWO24; }
    tx[2] = z;
    while (tx[tx.length - 1] === 0) tx.pop();   // skip zero terms
    n = kernelRemPio2(tx, e0);
  }
  if (hx < 0) { reduced0 = -reduced0; reduced1 = -reduced1; return -n; }
  return n;
}

export function sin(x: number): number {
  const ix = highWord(x) & 0x7fffffff;
  if (ix <= 0x3fe921fb) return kernelSin(x, 0, false);   // |x| ~<= pi/4
  if (ix >= 0x7ff00000) return NaN;   // Infinity or NaN
  switch (remPio2(x) & 3) {
    case 0: return kernelSin(reduced0, reduced1, true);
    case 1: return kernelCos(reduced0, reduced1);
    case 2: return -kernelSin(reduced0, reduced1, true);
    default: return -kernelCos(reduced0, reduced1);
  }
}

/**
 * V8's `Math.hypot` algorithm for two arguments: divide by the larger magnitude, square root of the sum of
 * squares, scale back. V8's Kahan sum is written out as a plain sum: with two summands its compensation is
 * never fed into a result, so both give the same bits.
 */
export function hypot(a: number, b: number): number {
  const x = Math.abs(a), y = Math.abs(b);
  if (x === Infinity || y === Infinity) return Infinity;   // even with a NaN (ECMA-262)
  if (x !== x || y !== y) return NaN;
  const max = x > y ? x : y;
  if (max === 0) return 0;
  const nx = x / max, ny = y / max;
  return Math.sqrt(nx * nx + ny * ny) * max;
}
