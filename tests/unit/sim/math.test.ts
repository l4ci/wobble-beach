import { describe, expect, it } from 'vitest';
import { hypot, sin } from '../../../src/sim/math';

const view = new DataView(new ArrayBuffer(8));
const fromHex = (h: string) => { view.setBigUint64(0, BigInt(h)); return view.getFloat64(0); };
const bitsOf = (x: number) => { view.setFloat64(0, x); return view.getBigUint64(0); };
const hexOf = (x: number) => `0x${bitsOf(x).toString(16).padStart(16, '0')}`;

/** Distance in representable doubles, across zero too. */
function ulps(a: number, b: number): bigint {
  const ordinal = (x: number) => { const v = bitsOf(Math.abs(x)); return x < 0 ? -v : v; };
  const d = ordinal(a) - ordinal(b);
  return d < 0n ? -d : d;
}

/** [x, sin(x) correctly rounded], from 300-bit arithmetic; regenerate with `node tests/unit/sim/gen-sin-reference.mjs`. */
const SIN_REFERENCE: [string, string][] = [
  ['0x401b99999999999a', '0x3fe282941bd81abf'], // 6.9
  ['0x4023cccccccccccd', '0xbfdd4844a120b670'], // 9.9
  ['0x40418ccccccccccd', '0xbfe0853858eceaa1'], // 35.1
  ['0xc0418ccccccccccd', '0x3fe0853858eceaa1'], // -35.1
  ['0x4044c00000000000', '0xbfe39a17bffb98c7'], // 41.5
  ['0x412e848000000000', '0xbfd6664b2568d867'], // 1000000
  ['0x4130000000000000', '0x3fd526ccb2fc8656'], // 1048576
  ['0xc008000000000000', '0xbfc210386db6d55b'], // -3
  ['0x3fb999999999999a', '0x3fb98eaecb8bcb2c'], // 0.1
  ['0x3fc999999999999a', '0x3fc96dff233dd2bc'], // 0.2
  ['0x4004000000000000', '0x3fe326af0dcfcab1'], // 2.5
  ['0x401c000000000000', '0x3fe50608c26d0a08'], // 7
  ['0x4059066666666666', '0xbfdabc60c6e652b0'], // 100.1
  ['0x408f426666666666', '0x3fee98b851de55bf'], // 1000.3
  ['0x415f651c06666666', '0x3fee475c6592c89d'], // 8230000.1
  ['0x01a56e1fc2f8f359', '0x01a56e1fc2f8f359'], // 1e-300
  ['0x81a56e1fc2f8f359', '0x81a56e1fc2f8f359'], // -1e-300
  ['0x3e40000000000000', '0x3e40000000000000'], // 7.450580596923828e-9
  ['0x3e50000000000000', '0x3e50000000000000'], // 1.4901161193847656e-8
  ['0x3ee4f8b588e368f1', '0x3ee4f8b588e1e8a2'], // 0.00001
  ['0xbee4f8b588e368f1', '0xbee4f8b588e1e8a2'], // -0.00001
  ['0x3fe0000000000000', '0x3fdeaee8744b05f0'], // 0.5
  ['0x3fe8f5c28f5c28f6', '0x3fe68143d72d4ce4'], // 0.78
  ['0xbfe8f5c28f5c28f6', '0xbfe68143d72d4ce4'], // -0.78
  ['0x3ff0000000000000', '0x3feaed548f090cee'], // 1
  ['0xbff0000000000000', '0xbfeaed548f090cee'], // -1
  ['0x4000000000000000', '0x3fed18f6ead1b446'], // 2
  ['0xc000000000000000', '0xbfed18f6ead1b446'], // -2
  ['0x3ff921fb54442d18', '0x3ff0000000000000'], // 1.5707963267948966
  ['0xbff921fb54442d18', '0xbff0000000000000'], // -1.5707963267948966
  ['0x3ff921fb54442d19', '0x3ff0000000000000'], // 1.5707963267948968
  ['0x4008000000000000', '0x3fc210386db6d55b'], // 3
  ['0x400921fb54442d18', '0x3ca1a62633145c07'], // 3.141592653589793
  ['0x4012d97c7f3321d2', '0xbff0000000000000'], // 4.71238898038469
  ['0x401921fb54442d18', '0xbcb1a62633145c07'], // 6.283185307179586
  ['0xc01921fb54442d18', '0x3cb1a62633145c07'], // -6.283185307179586
  ['0x401f6a7a2955385e', '0x3ff0000000000000'], // 7.853981633974483
  ['0x4024000000000000', '0xbfe1689ef5f34f52'], // 10
  ['0x403921fb54442d18', '0xbcd1a62633145c07'], // 25.132741228718345
  ['0x4049000000000000', '0xbfd0cabfe5fcdfc8'], // 50
  ['0x4059000000000000', '0xbfe03425b78c4db8'], // 100
  ['0xc059000000000000', '0x3fe03425b78c4db8'], // -100
  ['0x4076300000000000', '0xbeff9bd0307d1de3'], // 355
  ['0x4086300000000000', '0x3f0f9bd0303f6faf'], // 710
  ['0x408f400000000000', '0x3fea75cc150a206b'], // 1000
  ['0x40c81cd6c8b43958', '0xbfe687d5890974a5'], // 12345.678
  ['0x4036000000000000', '0xbf8220a29f6eb9f4'], // 22
  ['0x40f9639000000000', '0xbef40efdf1eb8de7'], // 103993
  ['0x412921fb33333333', '0xbfb0858be515492b'], // 823549.6
  ['0x412921fc00000000', '0x3fd51102efad6266'], // 823550
  ['0x4129bc65b6c8b439', '0xbfefb262fd174e65'], // 843314.857
  ['0xc12e848000000000', '0x3fd6664b2568d867'], // -1000000
  ['0x416312d000000000', '0x3fdaea414a8a3352'], // 10000000
  ['0x41d0000000000000', '0xbfe3c12353728caf'], // 1073741824
  ['0x430c6bf526340000', '0x3feb76f88136ceba'], // 1000000000000000
  ['0x4340000000000000', '0xbfeb2a66c8f35586'], // 9007199254740992
  ['0x4480f0cf064dd592', '0xbfeb453ab76bf397'], // 1e+22
  ['0xc480f0cf064dd592', '0x3feb453ab76bf397'], // -1e+22
  ['0x54b249ad2594c37d', '0xbfd85c5e5b929359'], // 1e+100
  ['0x6974e718d7d7625a', '0xbfe49b644938c64c'], // 1e+200
  ['0x7e37e43c8800759c', '0xbfea2c16b010e385'], // 1e+300
  ['0x7fefffffffffffff', '0x3f7452fc98b34e97'], // 1.7976931348623157e+308
  ['0xffefffffffffffff', '0xbf7452fc98b34e97'], // -1.7976931348623157e+308
  ['0x7506ac5b262ca1ff', '0x3ff0000000000000'], // 5.319372648326541e+255
];

describe('sin', () => {
  it('has 64 pinned values', () => expect(SIN_REFERENCE).toHaveLength(64));
  for (const [xHex, refHex] of SIN_REFERENCE) {
    const x = fromHex(xHex), ref = fromHex(refHex);
    it(`sin(${x}) is within 1 ulp of the 300-bit reference`, () => {
      expect(ulps(sin(x), ref), `sin = ${hexOf(sin(x))}, reference = ${refHex}`).toBeLessThanOrEqual(1n);
    });
  }
  it('keeps the sign of zero and is NaN off the number line', () => {
    expect(Object.is(sin(0), 0)).toBe(true);
    expect(Object.is(sin(-0), -0)).toBe(true);
    expect(sin(NaN)).toBeNaN();
    expect(sin(Infinity)).toBeNaN();
    expect(sin(-Infinity)).toBeNaN();
  });
});

describe('hypot', () => {
  it('handles exact and zero cases', () => {
    expect(hypot(3, 4)).toBe(5);
    expect(hypot(-3, 4)).toBe(5);
    expect(Object.is(hypot(0, 0), 0)).toBe(true);
    expect(Object.is(hypot(-0, -0), 0)).toBe(true);
  });
  it('lets Infinity win over NaN, in either position, and otherwise propagates NaN', () => {
    expect(hypot(Infinity, NaN)).toBe(Infinity);
    expect(hypot(NaN, -Infinity)).toBe(Infinity);
    expect(hypot(NaN, 1)).toBeNaN();
    expect(hypot(1, NaN)).toBeNaN();
  });
  it('neither underflows nor overflows', () => {
    expect(hypot(1e-200, 1e-200)).toBeCloseTo(1e-200 * Math.SQRT2, 210);
    expect(hypot(1e-200, 1e-200)).toBeGreaterThan(0);
    expect(hypot(1e200, 1e200) / 1e200).toBeCloseTo(Math.SQRT2, 14);
    expect(hypot(1e200, 1e200)).toBeLessThan(Infinity);
  });
  it('reproduces the spike pair bit for bit, in both argument orders', () => {
    const a = fromHex('0x4088359e59330000'), b = fromHex('0xc02a448019800000');
    expect(hexOf(hypot(a, b))).toBe('0x4088368256668a63');
    expect(hexOf(hypot(b, a))).toBe('0x4088368256668a63');
  });
});
