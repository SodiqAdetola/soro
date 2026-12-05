// T112 (TDD): scoring per-word judgements from verification mode (contracts/engine-api.md
// "Per-word speech scoring"; research A11 source (c)). The model judges each expected word; the
// engine checks the judgement against the profile's segmentation and applies the threshold, so
// scoring stays consistent across sources. A judgement whose word indexes do not match is
// rejected (the caller treats that as speech checking being unavailable).
import { describe, expect, it } from 'vitest';
import { loadProfile } from '../../src/profile/index.ts';
import { scoreVerifiedWords } from '../../src/index.ts';
import { cloneJson, yoProfileJson } from '../helpers/profiles.ts';

const r0 = loadProfile(cloneJson(yoProfileJson));
if (!r0.ok) throw new Error(JSON.stringify(r0.error));
const yo = r0.value;

const COLD_WATER = 'Mo fẹ́ omi tútù';
const GREETING = 'Ẹ káàrọ̀';
const flags = (...r: boolean[]) => r.map((recognised, index) => ({ index, recognised }));

const verify = (phraseIndex: number, words: { index: number; recognised: boolean }[], t?: number) =>
  scoreVerifiedWords({
    expected: [GREETING, COLD_WATER],
    verified: { phraseIndex, words },
    profile: yo,
    ...(t === undefined ? {} : { acceptThreshold: t }),
  });

describe('scoreVerifiedWords (yo)', () => {
  it('every word recognised gives correct, against the judged phrase', () => {
    expect(verify(1, flags(true, true, true, true))).toMatchObject({
      outcome: 'correct',
      matched: COLD_WATER,
      recognisedShare: 1,
    });
  });

  it('applies the threshold and lists the unrecognised words', () => {
    const r = verify(1, flags(true, true, true, false));
    expect(r).toMatchObject({ outcome: 'acceptedWithDifferences', recognisedShare: 0.75 });
    expect('words' in r && r.words[3]).toEqual({
      index: 3,
      expected: 'tútù',
      status: 'notRecognised',
    });
    expect(verify(1, flags(true, false, false, false))).toMatchObject({ outcome: 'incorrect' });
    expect(verify(1, flags(true, true, true, false), 1)).toMatchObject({ outcome: 'incorrect' });
  });

  it('accepts the judgements in any order', () => {
    const words = flags(true, true, false, true).reverse();
    expect(verify(1, words)).toMatchObject({ outcome: 'acceptedWithDifferences' });
  });

  it.each([
    ['a missing word', flags(true, true, true)],
    ['an extra word', flags(true, true, true, true, true)],
    ['a duplicated index', [...flags(true, true, true), { index: 2, recognised: true }]],
    ['an index out of range', [...flags(true, true, true), { index: 7, recognised: true }]],
    ['a non-integer index', [...flags(true, true, true), { index: 3.5, recognised: true }]],
  ])('rejects %s', (_label, words) => {
    expect(verify(1, words)).toEqual({ ok: false, error: 'INVALID_JUDGEMENT' });
  });

  it('rejects a phrase index that names no expected phrase', () => {
    expect(verify(2, flags(true, true))).toEqual({ ok: false, error: 'INVALID_JUDGEMENT' });
    expect(verify(-1, flags(true, true))).toEqual({ ok: false, error: 'INVALID_JUDGEMENT' });
  });
});
