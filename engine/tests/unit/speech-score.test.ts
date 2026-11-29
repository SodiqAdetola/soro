// T111 (TDD): per-word speech scoring of candidate text (contracts/engine-api.md "Per-word speech
// scoring"; FR-022, FR-023; research A11). Candidates come from a platform recogniser or a
// gateway transcription. The scorer strips the profile's `speech.stripDimensions` (tone for
// Yoruba), applies input equivalences, aligns words, and accepts a word when its edit-distance
// ratio is at most `maxWordEditRatio`. The default threshold is lenient: at least 60% of the
// expected words, rounded down, with a minimum of one.
import { describe, expect, it } from 'vitest';
import { loadProfile } from '../../src/profile/index.ts';
import { scoreSpeechCandidates, type SpeechScore } from '../../src/index.ts';
import { cloneJson, yoProfileJson } from '../helpers/profiles.ts';

const r0 = loadProfile(cloneJson(yoProfileJson));
if (!r0.ok) throw new Error(JSON.stringify(r0.error));
const yo = r0.value;

// "Mo fẹ́ omi tútù" (I want cold water): four words.
const COLD_WATER = 'Mo fẹ́ omi tútù';
const WATER_I_WANT = 'Omi ni mo fẹ́';

function score(
  candidates: string[],
  expected: string[] = [COLD_WATER],
  acceptThreshold?: number,
): SpeechScore {
  const r = scoreSpeechCandidates({
    candidates,
    expected,
    profile: yo,
    ...(acceptThreshold === undefined ? {} : { acceptThreshold }),
  });
  if (!('outcome' in r)) throw new Error(`unexpected: ${JSON.stringify(r)}`);
  return r;
}

const notRecognised = (s: SpeechScore) =>
  s.words.filter((w) => w.status === 'notRecognised').map((w) => w.index);

describe('scoreSpeechCandidates (yo)', () => {
  it('every word recognised gives correct', () => {
    const s = score([COLD_WATER]);
    expect(s.outcome).toBe('correct');
    expect(s.matched).toBe(COLD_WATER);
    expect(s.recognisedShare).toBe(1);
    expect(s.words).toEqual([
      { index: 0, expected: 'Mo', status: 'recognised' },
      { index: 1, expected: 'fẹ́', status: 'recognised' },
      { index: 2, expected: 'omi', status: 'recognised' },
      { index: 3, expected: 'tútù', status: 'recognised' },
    ]);
  });

  it('3 of 4 words with the 60% default gives acceptedWithDifferences, listing the missed word', () => {
    const s = score(['mo fẹ omi']);
    expect(s.outcome).toBe('acceptedWithDifferences');
    expect(s.recognisedShare).toBe(0.75);
    expect(notRecognised(s)).toEqual([3]);
  });

  it('clearly different words give incorrect, with every word listed', () => {
    const s = score(['Ẹ káàrọ̀ o']);
    expect(s.outcome).toBe('incorrect');
    expect(notRecognised(s)).toEqual([0, 1, 2, 3]);
    expect(s.recognisedShare).toBe(0);
  });

  it('tolerates tone differences: tone is never scored', () => {
    expect(score(['mo fẹ̀ ómì tùtú']).outcome).toBe('correct');
    expect(score(['mo fẹ omi tutu']).outcome).toBe('correct');
  });

  it('applies lenient input equivalences (an unmarked letter for an underdotted one)', () => {
    expect(score(['mo fe omi tutu']).outcome).toBe('correct');
  });

  it('ignores case and punctuation, and NFD input scores like NFC', () => {
    expect(score(['MO FẸ, OMI TUTU!']).outcome).toBe('correct');
    expect(score([COLD_WATER.normalize('NFD')]).outcome).toBe('correct');
  });

  it('accepts a small misrecognition within maxWordEditRatio, and not a larger one', () => {
    expect(score(['mo fe omu tutu']).outcome).toBe('correct'); // 1 of 3 letters
    const s = score(['mo fe aba tutu']);
    expect(s.outcome).toBe('acceptedWithDifferences');
    expect(notRecognised(s)).toEqual([2]);
  });

  it('extra words in the candidate do not count against it', () => {
    expect(score(['um mo fe omi tutu o']).outcome).toBe('correct');
  });

  it('an exercise threshold overrides the default', () => {
    expect(score(['mo fe omi'], [COLD_WATER], 1).outcome).toBe('incorrect');
    expect(score(['mo'], [COLD_WATER], 0.25).outcome).toBe('acceptedWithDifferences');
  });

  it('needs at least one recognised word, even when 60% rounds down to zero', () => {
    expect(score([''], ['omi']).outcome).toBe('incorrect');
    expect(score([], ['omi']).outcome).toBe('incorrect');
    expect(score(['omi'], ['omi']).outcome).toBe('correct');
  });

  it('with several candidates and expected phrases, uses the best pairing', () => {
    const s = score(['mo fe omi', 'mo fe omi tutu'], [WATER_I_WANT, COLD_WATER]);
    expect(s.outcome).toBe('correct');
    expect(s.matched).toBe(COLD_WATER);
    const t = score(['omi ni mo fe'], [COLD_WATER, WATER_I_WANT]);
    expect(t.matched).toBe(WATER_I_WANT);
    expect(t.outcome).toBe('correct');
  });

  it('a punctuation-only token is not a spoken word, but indexes still follow the profile', () => {
    const s = score(['mo fe omi tutu'], ['Mo fẹ́ — omi tútù']);
    expect(s.outcome).toBe('correct');
    expect(s.words.map((w) => w.index)).toEqual([0, 1, 3, 4]);
  });
});
