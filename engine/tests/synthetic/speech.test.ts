// T112 (TDD): speech scoring against the synthetic test language (constitution Principles I, II
// and VII). zz-synthetic has `segmentation: none`, so every character cluster is a token and is
// scored as one "word"; it strips the invented `quantity` dimension for speech, and its `glow`
// typed-letter equivalences apply.
import { describe, expect, it } from 'vitest';
import { loadProfile } from '../../src/profile/index.ts';
import { scoreSpeechCandidates, scoreVerifiedWords } from '../../src/index.ts';
import { cloneJson, zzProfileJson } from '../helpers/profiles.ts';

const r0 = loadProfile(cloneJson(zzProfileJson));
if (!r0.ok) throw new Error(JSON.stringify(r0.error));
const zz = r0.value;

const ALEF = 'א';
const BET = 'ב';
const GIMEL = 'ג';
const DALET = 'ד';
const QAMATS = 'ָ'; // quantity: stripped for speech
const DAGESH = 'ּ'; // glow: typed BET is equivalent to BET + DAGESH

const EXPECTED = `${ALEF}${QAMATS}${BET}${DAGESH}${GIMEL}`; // three tokens

const score = (candidate: string) =>
  scoreSpeechCandidates({ candidates: [candidate], expected: [EXPECTED], profile: zz });

describe('speech scoring (zz-synthetic, segmentation none)', () => {
  it('scores per character token, with stripped dimensions and equivalences', () => {
    const r = score(`${ALEF}${BET}${GIMEL}`);
    expect(r).toMatchObject({ outcome: 'correct', recognisedShare: 1 });
    expect('words' in r && r.words.map((w) => w.index)).toEqual([0, 1, 2]);
  });

  it('a different character is one unrecognised token', () => {
    const r = score(`${ALEF}${DALET}${GIMEL}`);
    expect(r).toMatchObject({ outcome: 'acceptedWithDifferences' });
    expect('words' in r && r.words.filter((w) => w.status === 'notRecognised')).toEqual([
      { index: 1, expected: `${BET}${DAGESH}`, status: 'notRecognised' },
    ]);
    expect(score(`${DALET}${DALET}${DALET}`)).toMatchObject({ outcome: 'incorrect' });
  });

  it('verification judgements are checked against the per-character segmentation', () => {
    const ok = scoreVerifiedWords({
      expected: [EXPECTED],
      verified: {
        phraseIndex: 0,
        words: [0, 1, 2].map((index) => ({ index, recognised: index !== 2 })),
      },
      profile: zz,
    });
    expect(ok).toMatchObject({ outcome: 'acceptedWithDifferences' });
    const bad = scoreVerifiedWords({
      expected: [EXPECTED],
      verified: { phraseIndex: 0, words: [{ index: 0, recognised: true }] },
      profile: zz,
    });
    expect(bad).toEqual({ ok: false, error: 'INVALID_JUDGEMENT' });
  });
});
