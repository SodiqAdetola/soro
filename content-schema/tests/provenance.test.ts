// T233: audio provenance (data-model.md `ContentItem.provenance`; FR-010, FR-012; decided
// 2026-11-29: no native-speaker recordings). Every audio item is AI-synthesised from an approved
// text item, with the provider, model, voice, settings, speech input and clip fingerprint.
import { describe, expect, it } from 'vitest';
import { contentItemSchema, provenanceSchema } from '../src/item.ts';

const synthesized = {
  origin: 'aiSynthesized',
  provider: 'fixture',
  model: 'fixture-tts-1',
  voiceId: 'voice-1',
  voiceName: 'Voice One',
  voiceLocale: 'xx-XX',
  settings: { speakingRate: 1, pitch: 0 },
  speechInput: { kind: 'text' },
  sourceItemId: 'zz.w1',
  sourceItemVersion: 1,
  fingerprint: 'a'.repeat(64),
  createdAt: '2026-11-30T12:00:00Z',
};

const audioItem = (provenance: unknown) => ({
  itemId: 'zz.w1.clip',
  version: 1,
  languageCode: 'zz-synthetic',
  kind: 'audio',
  text: 'w',
  mediaPath: 'media/w.m4a',
  sha256: 'b'.repeat(64),
  bytes: 10,
  provenance,
  approval: { status: 'drafted', baseline: 'b' },
  withdrawn: false,
});

describe('aiSynthesized provenance', () => {
  it('records the provider, voice, settings, speech input, source text and fingerprint', () => {
    expect(provenanceSchema.parse(synthesized)).toEqual(synthesized);
  });

  it('defaults the speech input to the displayed text', () => {
    const { speechInput: _, ...rest } = synthesized;
    expect(provenanceSchema.parse(rest)).toMatchObject({ speechInput: { kind: 'text' } });
  });

  it.each([
    'provider',
    'model',
    'voiceId',
    'voiceName',
    'sourceItemId',
    'sourceItemVersion',
    'fingerprint',
  ])('requires %s', (key) => {
    const p: Record<string, unknown> = { ...synthesized };
    delete p[key];
    expect(provenanceSchema.safeParse(p).success).toBe(false);
  });

  // FR-106 (2026-12-05): the voice character's key is recorded so the next version keeps it;
  // designed voices have no separate locale, so voiceLocale is kept only for older clips.
  it('records the voice key, and voiceLocale is optional', () => {
    const { voiceLocale: _l, ...rest } = synthesized;
    const withKey = { ...rest, voiceId: 'voice_abc', voiceName: 'Tola', voiceKey: 'tola' };
    expect(provenanceSchema.parse(withKey)).toEqual(withKey);
    expect(provenanceSchema.safeParse({ ...withKey, voiceKey: 'Tola' }).success).toBe(false);
  });

  // T300: a word clip spoken in a carrier phrase records where it was cut; takes are numbered.
  it('records the carrier cut and the take', () => {
    const trim = {
      method: 'carrierPause',
      sourceSeconds: 2.4,
      pauseStartSec: 1.1,
      pauseEndSec: 1.5,
      cutSec: 1.46,
      fadeMs: 10,
    };
    const p = { ...synthesized, trim, take: { index: 2, of: 3 } };
    expect(provenanceSchema.parse(p)).toEqual(p);
    expect(provenanceSchema.safeParse({ ...p, trim: { ...trim, method: 'x' } }).success).toBe(
      false,
    );
    expect(provenanceSchema.safeParse({ ...p, trim: { ...trim, cutSec: 3 } }).success).toBe(false);
    expect(provenanceSchema.safeParse({ ...p, take: { index: 4, of: 3 } }).success).toBe(false);
    expect(provenanceSchema.safeParse({ ...p, take: { index: 0, of: 3 } }).success).toBe(false);
  });

  it('refuses a fingerprint that is not a SHA-256', () => {
    expect(provenanceSchema.safeParse({ ...synthesized, fingerprint: 'abc' }).success).toBe(false);
  });

  it('an audio item must be aiSynthesized: humanAuthored audio (a recording) is refused', () => {
    expect(contentItemSchema.safeParse(audioItem(synthesized)).success).toBe(true);
    const human = { origin: 'humanAuthored', author: 'someone', createdAt: '2026-11-30T12:00:00Z' };
    const r = contentItemSchema.safeParse(audioItem(human));
    expect(r.success).toBe(false);
    expect(r.error!.issues.map((i) => i.message)).toContain('audioMustBeSynthesized');
  });

  it('only audio is aiSynthesized', () => {
    const text = {
      ...audioItem(synthesized),
      kind: 'text',
      mediaPath: undefined,
      sha256: undefined,
      bytes: undefined,
    };
    const r = contentItemSchema.safeParse(text);
    expect(r.success).toBe(false);
    expect(r.error!.issues.map((i) => i.message)).toContain('synthesizedOnlyForAudio');
  });
});
