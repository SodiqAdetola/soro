// T068 (TDD): the hybrid logical clock (research A8; contracts/engine-api.md "Sync merge").
// An HLC is a string whose ordinary string order is the clock order: wall time, then counter,
// then device ID. That lets Postgres compare it as text (COLLATE "C") with the same result.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { compareHlc, HLC_ZERO, hlcMax, hlcNow, isHlc, parseHlc } from '../../src/index.ts';

const DEV_A = '0190a1b2-0000-7000-8000-00000000000a';
const DEV_B = '0190a1b2-0000-7000-8000-00000000000b';

describe('hlcNow', () => {
  it('takes the wall clock when it is ahead, with a zero counter', () => {
    const h = hlcNow(HLC_ZERO, 1_700_000_000_000, DEV_A);
    expect(parseHlc(h)).toEqual({ wallMs: 1_700_000_000_000, counter: 0, deviceId: DEV_A });
  });

  it('bumps the counter when the wall clock has not moved', () => {
    const a = hlcNow(HLC_ZERO, 1000, DEV_A);
    const b = hlcNow(a, 1000, DEV_A);
    expect(parseHlc(b)).toEqual({ wallMs: 1000, counter: 1, deviceId: DEV_A });
  });

  it('stays ahead of the previous clock when the wall clock goes backwards', () => {
    const a = hlcNow(HLC_ZERO, 5000, DEV_A);
    const b = hlcNow(a, 1000, DEV_A);
    expect(compareHlc(b, a)).toBe(1);
    expect(parseHlc(b)).toEqual({ wallMs: 5000, counter: 1, deviceId: DEV_A });
  });

  it('stays ahead of a clock received from another device that runs fast', () => {
    const remote = hlcNow(HLC_ZERO, 9_000_000, DEV_B);
    const local = hlcNow(remote, 1000, DEV_A);
    expect(compareHlc(local, remote)).toBe(1);
    expect(parseHlc(local).deviceId).toBe(DEV_A);
  });

  it('carries into the wall time when the counter is exhausted', () => {
    let h = hlcNow(HLC_ZERO, 1000, DEV_A);
    for (let i = 0; i < 100_000; i++) h = hlcNow(h, 1000, DEV_A);
    const p = parseHlc(h);
    expect(p.wallMs).toBe(1001);
    expect(isHlc(h)).toBe(true);
  });

  it('ignores a wall time that is not a finite, non-negative number', () => {
    const a = hlcNow(HLC_ZERO, 1000, DEV_A);
    for (const bad of [Number.NaN, -1, Number.POSITIVE_INFINITY]) {
      const b = hlcNow(a, bad, DEV_A);
      expect(compareHlc(b, a)).toBe(1);
      expect(parseHlc(b).wallMs).toBe(1000);
    }
  });

  it('refuses a device ID outside the safe alphabet', () => {
    expect(() => hlcNow(HLC_ZERO, 1, 'has space')).toThrow();
    expect(() => hlcNow(HLC_ZERO, 1, '')).toThrow();
  });

  it('is monotonic for any sequence of wall times, including skew and regression', () => {
    fc.assert(
      fc.property(
        fc.array(fc.oneof(fc.integer({ min: 0, max: 2_000 }), fc.constant(1e13)), {
          maxLength: 200,
        }),
        (walls) => {
          let prev = HLC_ZERO;
          for (const w of walls) {
            const next = hlcNow(prev, w, DEV_A);
            expect(compareHlc(next, prev)).toBe(1);
            expect(next > prev).toBe(true);
            prev = next;
          }
        },
      ),
    );
  });
});

describe('ordering', () => {
  it('orders by wall time, then counter, then device ID', () => {
    const a = hlcNow(HLC_ZERO, 1000, DEV_A);
    const b = hlcNow(HLC_ZERO, 1000, DEV_B);
    expect(compareHlc(a, b)).toBe(-1);
    expect(compareHlc(b, a)).toBe(1);
    expect(compareHlc(a, a)).toBe(0);
    expect(hlcMax(a, b)).toBe(b);
    expect(hlcMax(b, a)).toBe(b);
  });

  it('agrees with plain string order, so the server can compare it as text', () => {
    const arbHlc = fc
      .record({
        wall: fc.integer({ min: 0, max: 1e13 }),
        steps: fc.integer({ min: 0, max: 3 }),
        dev: fc.constantFrom(DEV_A, DEV_B, 'z', 'A', '0'),
      })
      .map(({ wall, steps, dev }) => {
        let h = hlcNow(HLC_ZERO, wall, dev);
        for (let i = 0; i < steps; i++) h = hlcNow(h, wall, dev);
        return h;
      });
    fc.assert(
      fc.property(arbHlc, arbHlc, (x, y) => {
        const byString = x < y ? -1 : x > y ? 1 : 0;
        expect(compareHlc(x, y)).toBe(byString);
      }),
    );
  });

  it('is deterministic: parse and format round-trip', () => {
    const h = hlcNow(hlcNow(HLC_ZERO, 42, DEV_A), 42, DEV_A);
    const p = parseHlc(h);
    expect(hlcNow(HLC_ZERO, p.wallMs, p.deviceId) < h).toBe(true);
    expect(isHlc(h)).toBe(true);
    expect(isHlc('nonsense')).toBe(false);
    expect(isHlc(HLC_ZERO)).toBe(true);
  });
});
