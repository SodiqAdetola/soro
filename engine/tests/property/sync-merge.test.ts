// T067 and T208 (TDD): merge laws for progress sync (contracts/engine-api.md "Sync merge";
// research A8; data-model.md `lesson_attempts.hlc`, `learner_settings.key`,
// `learning_item_outcomes`). States are built from op logs, as on the device and the server.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  applyOps,
  compareHlc,
  EMPTY_PROGRESS,
  HLC_ZERO,
  hlcNow,
  merge,
  NEVER_SYNCED_SETTINGS,
  type ProgressState,
  type SyncOp,
} from '../../src/index.ts';

const DEVICES = ['dev-a', 'dev-b', 'dev-c'] as const;
const LESSONS = ['l1', 'l2', 'l3'] as const;
const KEYS = ['theme', 'wifiOnly', 'micConsent'] as const;

const arbHlc = fc
  .record({
    wall: fc.integer({ min: 0, max: 30 }),
    bump: fc.integer({ min: 0, max: 2 }),
    dev: fc.constantFrom(...DEVICES),
  })
  .map(({ wall, bump, dev }) => {
    let h = hlcNow(HLC_ZERO, wall, dev);
    for (let i = 0; i < bump; i++) h = hlcNow(h, wall, dev);
    return { hlc: h, deviceId: dev };
  });

const arbOutcomeItem = fc.record({
  outcomeId: fc.uuid({ version: 7 }),
  learningItemId: fc.constantFrom('li.1', 'li.2'),
  outcome: fc.constantFrom('correct', 'acceptedWithDifferences', 'incorrect', 'skipped'),
  dimensionIds: fc.subarray(['tone', 'underdot']),
});

const arbBody = fc.oneof(
  fc.record({ kind: fc.constant('completeLesson'), lessonId: fc.constantFrom(...LESSONS) }),
  fc.record({ kind: fc.constant('unlockLesson'), lessonId: fc.constantFrom(...LESSONS) }),
  fc.record({
    kind: fc.constant('putAttempt'),
    lessonId: fc.constantFrom(...LESSONS),
    state: fc.oneof(fc.constant(null), fc.record({ v: fc.constant(1), position: fc.nat(9) })),
  }),
  fc.record({
    kind: fc.constant('putSetting'),
    key: fc.constantFrom(...KEYS),
    value: fc.oneof(fc.boolean(), fc.constantFrom('system', 'light', 'dark')),
  }),
  fc.record({
    kind: fc.constant('recordItemOutcomes'),
    courseId: fc.constant('c1'),
    lessonId: fc.constantFrom(...LESSONS),
    exerciseId: fc.constantFrom('e1', 'e2'),
    inputKind: fc.constantFrom('typed', 'tiles', 'selected', 'spoken'),
    items: fc.array(arbOutcomeItem, { minLength: 1, maxLength: 3 }),
  }),
);

const arbOp: fc.Arbitrary<SyncOp> = fc
  .tuple(fc.uuid({ version: 7 }), arbHlc, arbBody)
  .map(([opId, clock, body]) => ({ opId, ...clock, ...body }) as SyncOp);

const arbOps = fc.array(arbOp, { maxLength: 25 });
const arbState = arbOps.map((ops) => applyOps(EMPTY_PROGRESS, ops));

const keys = (r: Readonly<Record<string, unknown>>) => Object.keys(r).sort();

describe('merge laws', () => {
  it('is commutative', () => {
    fc.assert(
      fc.property(arbState, arbState, (a, b) => {
        expect(merge(a, b)).toEqual(merge(b, a));
      }),
    );
  });

  it('is associative', () => {
    fc.assert(
      fc.property(arbState, arbState, arbState, (a, b, c) => {
        expect(merge(merge(a, b), c)).toEqual(merge(a, merge(b, c)));
      }),
    );
  });

  it('is idempotent', () => {
    fc.assert(
      fc.property(arbState, (a) => {
        expect(merge(a, a)).toEqual(a);
      }),
    );
  });

  it('has the empty state as identity', () => {
    fc.assert(
      fc.property(arbState, (a) => {
        expect(merge(a, EMPTY_PROGRESS)).toEqual(a);
      }),
    );
  });

  it('never removes a completion, an unlock or an item outcome', () => {
    fc.assert(
      fc.property(arbState, arbState, (a, b) => {
        const m = merge(a, b);
        for (const k of keys(a.completions)) expect(m.completions).toHaveProperty([k]);
        for (const k of keys(a.unlocks)) expect(m.unlocks).toHaveProperty([k]);
        for (const k of keys(a.itemOutcomes)) expect(m.itemOutcomes).toHaveProperty([k]);
      }),
    );
  });

  it('keeps the earliest completion HLC (first_completed_hlc)', () => {
    fc.assert(
      fc.property(arbState, arbState, (a, b) => {
        const m = merge(a, b);
        for (const [k, h] of Object.entries(m.completions)) {
          for (const s of [a, b]) {
            const other = s.completions[k];
            if (other !== undefined) expect(compareHlc(h, other)).toBeLessThanOrEqual(0);
          }
        }
      }),
    );
  });
});

describe('applyOps', () => {
  it('gives the same result whatever order the ops arrive in', () => {
    fc.assert(
      fc.property(
        arbOps.chain((ops) =>
          fc.tuple(fc.constant(ops), fc.shuffledSubarray(ops, { minLength: ops.length })),
        ),
        ([ops, shuffled]) => {
          expect(applyOps(EMPTY_PROGRESS, shuffled)).toEqual(applyOps(EMPTY_PROGRESS, ops));
        },
      ),
    );
  });

  it('applying the same ops again changes nothing', () => {
    fc.assert(
      fc.property(arbState, arbOps, (s, ops) => {
        const once = applyOps(s, ops);
        expect(applyOps(once, ops)).toEqual(once);
        expect(applyOps(s, [...ops, ...ops])).toEqual(once);
      }),
    );
  });

  it('equals merging the states the ops build separately', () => {
    fc.assert(
      fc.property(arbOps, arbOps, (x, y) => {
        expect(applyOps(EMPTY_PROGRESS, [...x, ...y])).toEqual(
          merge(applyOps(EMPTY_PROGRESS, x), applyOps(EMPTY_PROGRESS, y)),
        );
      }),
    );
  });

  it('keeps, per lesson, the attempt with the latest HLC (last writer wins)', () => {
    fc.assert(
      fc.property(arbOps, (ops) => {
        const s = applyOps(EMPTY_PROGRESS, ops);
        for (const lessonId of LESSONS) {
          const puts = ops.filter(
            (o): o is Extract<SyncOp, { kind: 'putAttempt' }> =>
              o.kind === 'putAttempt' && o.lessonId === lessonId,
          );
          if (puts.length === 0) {
            expect(s.attempts[lessonId]).toBeUndefined();
            continue;
          }
          const latest = puts.reduce((w, o) => (compareHlc(o.hlc, w.hlc) > 0 ? o : w));
          expect(s.attempts[lessonId]?.hlc).toBe(latest.hlc);
        }
      }),
    );
  });

  it('keeps, per setting key, the value with the latest HLC, and never micConsent', () => {
    fc.assert(
      fc.property(arbOps, (ops) => {
        const s = applyOps(EMPTY_PROGRESS, ops);
        for (const key of NEVER_SYNCED_SETTINGS) expect(s.settings).not.toHaveProperty([key]);
        for (const key of ['theme', 'wifiOnly']) {
          const puts = ops.filter(
            (o): o is Extract<SyncOp, { kind: 'putSetting' }> =>
              o.kind === 'putSetting' && o.key === key,
          );
          if (puts.length === 0) continue;
          const latest = puts.reduce((w, o) => (compareHlc(o.hlc, w.hlc) > 0 ? o : w));
          // Equal HLCs (possible in this generator) fall back to canonical JSON in the engine,
          // so the winner is one of the writes at the latest HLC, whatever their order.
          const tied = puts.filter((o) => o.hlc === latest.hlc).map((o) => o.value);
          expect(s.settings[key]!.hlc).toBe(latest.hlc);
          expect(tied).toContainEqual(s.settings[key]!.value);
          expect(applyOps(EMPTY_PROGRESS, [...ops].reverse()).settings[key]).toEqual(
            s.settings[key],
          );
        }
      }),
    );
  });

  it('breaks an equal-HLC tie between settings writes the same way in any order', () => {
    const hlc = hlcNow(HLC_ZERO, 5, 'dev-a');
    const put = (n: number, value: string): SyncOp => ({
      opId: `0190a000-0000-7000-8000-00000000000${n}`,
      deviceId: 'dev-a',
      hlc,
      kind: 'putSetting',
      key: 'theme',
      value,
    });
    const ab = applyOps(EMPTY_PROGRESS, [put(1, 'a'), put(2, 'z')]).settings.theme;
    const ba = applyOps(EMPTY_PROGRESS, [put(2, 'z'), put(1, 'a')]).settings.theme;
    expect(ab).toEqual(ba);
  });

  it('holds every item outcome ever recorded, once, by outcomeId (T208)', () => {
    fc.assert(
      fc.property(arbOps, (ops) => {
        const s = applyOps(EMPTY_PROGRESS, ops);
        const ids = new Set(
          ops.flatMap((o) =>
            o.kind === 'recordItemOutcomes' ? o.items.map((i) => i.outcomeId) : [],
          ),
        );
        expect(keys(s.itemOutcomes)).toEqual([...ids].sort());
      }),
    );
  });
});

describe('examples', () => {
  const at = (wall: number, dev: string) => ({ hlc: hlcNow(HLC_ZERO, wall, dev), deviceId: dev });

  it('breaks an HLC tie between devices by device ID', () => {
    const fromA: SyncOp = {
      opId: 'o1',
      ...at(5, 'dev-a'),
      kind: 'putAttempt',
      lessonId: 'l1',
      state: { v: 1, position: 1 },
    };
    const fromB: SyncOp = {
      opId: 'o2',
      ...at(5, 'dev-b'),
      kind: 'putAttempt',
      lessonId: 'l1',
      state: { v: 1, position: 2 },
    };
    for (const ops of [
      [fromA, fromB],
      [fromB, fromA],
    ]) {
      expect(applyOps(EMPTY_PROGRESS, ops).attempts.l1?.state).toEqual({ v: 1, position: 2 });
    }
  });

  it('a newer cleared attempt (null) wins over an older in-progress one', () => {
    const s = applyOps(EMPTY_PROGRESS, [
      { opId: 'o1', ...at(1, 'dev-a'), kind: 'putAttempt', lessonId: 'l1', state: { v: 1 } },
      { opId: 'o2', ...at(2, 'dev-b'), kind: 'putAttempt', lessonId: 'l1', state: null },
    ]);
    expect(s.attempts.l1).toEqual({ state: null, hlc: at(2, 'dev-b').hlc });
  });

  it('drops micConsent even from a state that holds it', () => {
    const bad: ProgressState = {
      ...EMPTY_PROGRESS,
      settings: { micConsent: { value: true, hlc: at(1, 'dev-a').hlc } },
    };
    expect(merge(bad, EMPTY_PROGRESS).settings).toEqual({});
  });

  it('is safe with prototype-like keys', () => {
    const s = applyOps(EMPTY_PROGRESS, [
      { opId: 'o1', ...at(1, 'dev-a'), kind: 'completeLesson', lessonId: '__proto__' },
      { opId: 'o2', ...at(1, 'dev-a'), kind: 'completeLesson', lessonId: 'constructor' },
    ]);
    expect(keys(s.completions)).toEqual(['__proto__', 'constructor']);
    expect(keys(merge(s, s).completions)).toEqual(['__proto__', 'constructor']);
  });
});
