// T298 (TDD): voice assignment (FR-106; contracts/language-bundle.md "tts.json"). Each spoken text
// item gets one voice character, from its item ID, balanced across the voices, and keeps it.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ttsConfigSchema, ttsVoicesOf, type TtsConfig } from '@soro/content-schema';
import { describe, expect, it } from 'vitest';
import { assignVoice, selfIntroducedVoice } from '../src/lib/voices.ts';

const voice = (key: string) => ({
  key,
  character: key,
  role: 'r',
  voiceId: `voice_${key}`,
  design: 'd',
  style: null,
});
const tts = (keys: string[]): TtsConfig =>
  ttsConfigSchema.parse({
    languageCode: 'zz-synthetic',
    provider: 'p1',
    model: 'm1',
    voices: keys.map(voice),
    sampleRateHz: 24000,
    phoneticInput: { supported: false, formats: [] },
  });

const IDS = Array.from({ length: 3000 }, (_, i) => `zz.unit${i % 40}.item${i}`);
const assignAll = (t: TtsConfig) => new Map(IDS.map((id) => [id, assignVoice(t, id)!.key]));

describe('assignVoice (T298)', () => {
  it('is deterministic: the same item always gets the same voice', () => {
    const t = tts(['a', 'b', 'c']);
    for (const id of IDS.slice(0, 50)) expect(assignVoice(t, id)).toEqual(assignVoice(t, id));
  });

  it('does not depend on the order of the voices', () => {
    expect(assignAll(tts(['a', 'b', 'c']))).toEqual(assignAll(tts(['c', 'a', 'b'])));
  });

  it('balances items across three voices (each 30–37% of 3,000)', () => {
    const counts = new Map<string, number>();
    for (const k of assignAll(tts(['a', 'b', 'c'])).values()) {
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    expect([...counts.keys()].sort()).toEqual(['a', 'b', 'c']);
    for (const n of counts.values()) {
      expect(n / IDS.length).toBeGreaterThanOrEqual(0.3);
      expect(n / IDS.length).toBeLessThanOrEqual(0.37);
    }
  });

  it('adding a voice moves only items to the new voice', () => {
    const before = assignAll(tts(['a', 'b', 'c']));
    const after = assignAll(tts(['a', 'b', 'c', 'd']));
    let moved = 0;
    for (const [id, k] of after) {
      if (k !== before.get(id)) {
        expect(k).toBe('d');
        moved++;
      }
    }
    expect(moved / IDS.length).toBeGreaterThan(0.2);
    expect(moved / IDS.length).toBeLessThan(0.3);
  });

  it('removing a voice moves only that voice’s items', () => {
    const before = assignAll(tts(['a', 'b', 'c']));
    const after = assignAll(tts(['a', 'c']));
    for (const [id, k] of before) if (k !== 'b') expect(after.get(id)).toBe(k);
  });

  it('keeps the voice an item already has while its key is listed', () => {
    const t = tts(['a', 'b', 'c']);
    const id = IDS[0]!;
    const natural = assignVoice(t, id)!.key;
    const other = ['a', 'b', 'c'].find((k) => k !== natural)!;
    expect(assignVoice(t, id, other)!.key).toBe(other);
    // A key no longer listed falls back to the item's own assignment.
    expect(assignVoice(t, id, 'gone')!.key).toBe(natural);
  });

  it('gives no voice for a language with no provider', () => {
    const none = ttsConfigSchema.parse({ languageCode: 'zz-synthetic', provider: 'none' });
    expect(assignVoice(none, 'x')).toBeNull();
  });
});

describe('the Yoruba voices (FR-106)', () => {
  const repoRoot = path.resolve(import.meta.dirname, '../..');
  const yo = ttsConfigSchema.parse(
    JSON.parse(readFileSync(path.join(repoRoot, 'content/languages/yo/tts.json'), 'utf8')),
  );

  // Decided 2026-12-05: no style prompt (the designed voices carry their accents), temperature 1
  // (in `pronunciation` since T300, with the carrier phrase for word clips).
  it('are Tola, Kemi and Bisi on gemini-3.8-flash-tts, with no style and temperature 1', () => {
    expect(yo).toMatchObject({
      provider: 'google',
      model: 'gemini-3.8-flash-tts',
      pronunciation: { carrierPhrase: 'Ọ̀rọ̀ náà ni… {word}.'.normalize('NFC'), temperature: 1 },
    });
    expect(yo).not.toHaveProperty('providerSettings');
    const voices = ttsVoicesOf(yo);
    expect(voices.map((v) => [v.key, v.character.normalize('NFC'), v.voiceId])).toEqual([
      ['tola', 'Tola', 'voice_hnw6tcazuaqa'],
      // Shown plain (decided 2026-12-27); the profile's properNames hold the marked forms.
      ['kemi', 'Kemi', 'voice_wmcmaeay74ry'],
      ['bisi', 'Bisi', 'voice_zhc5qgocq71n'],
    ]);
    for (const v of voices) {
      expect(v.style).toBeNull();
      expect(v.design.startsWith('docs/audio/voice-characters.md')).toBe(true);
      expect(v.voiceId).not.toBe('TO_CONFIRM');
    }
  });
});

// Added 2026-12-27: a character introducing themselves speaks in their own voice.
describe('selfIntroducedVoice', () => {
  const repo = path.resolve(import.meta.dirname, '../..');
  const yo = (f: string) =>
    JSON.parse(readFileSync(path.join(repo, 'content/languages/yo', f), 'utf8'));
  const yoTts = ttsConfigSchema.parse(yo('tts.json'));
  const names = yo('profile.json').properNames;
  const N = (s: string) => s.normalize('NFC');

  it('gives a Yoruba self-introduction its character’s voice, the name in either form', () => {
    expect(selfIntroducedVoice(yoTts, N('Orúkọ mi ni Bisi.'), names)?.key).toBe('bisi');
    expect(selfIntroducedVoice(yoTts, N('Ẹ káàárọ̀. Orúkọ mi ni Kẹ́mi.'), names)?.key).toBe('kemi');
    expect(selfIntroducedVoice(yoTts, N('Èmi ni Tola'), names)?.key).toBe('tola');
    expect(selfIntroducedVoice(yoTts, N('Tola ni orúkọ mi.'), names)?.key).toBe('tola');
  });

  it('leaves any other sentence to the usual assignment', () => {
    expect(selfIntroducedVoice(yoTts, N('Bisi ń bọ̀.'), names)).toBeNull();
    expect(selfIntroducedVoice(yoTts, N('Orúkọ mi ni Bisiola.'), names)).toBeNull();
    expect(selfIntroducedVoice(yoTts, N('Kí ni orúkọ yín?'), names)).toBeNull();
  });
});
