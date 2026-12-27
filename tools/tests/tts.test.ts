// T244 (TDD): synthesis is routed by the bundle's `tts.json`, never by code
// (contracts/language-bundle.md "tts.json"). Recorded-fixture providers only; no network.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createFixtureTts } from '@soro/ai';
import { ttsConfigSchema, type TtsConfig } from '@soro/content-schema';
import { describe, expect, it } from 'vitest';
import { synthesizeFor } from '../src/lib/tts.ts';

const v = (key: string, voiceId: string) => ({
  key,
  character: key,
  role: 'fixture',
  voiceId,
  design: 'docs/audio/voice-characters.md',
  style: 'Speak clearly.',
});
const voice = (over: Record<string, unknown> = {}): TtsConfig =>
  ttsConfigSchema.parse({
    languageCode: 'zz-synthetic',
    provider: 'p1',
    model: 'm1',
    voices: [v('a', 'v1'), v('b', 'v2')],
    sampleRateHz: 24000,
    phoneticInput: { supported: false, formats: [] },
    g2p: null,
    ...over,
  });

const req = { text: 'tòkà', speechInput: { kind: 'text' as const }, voiceKey: 'a' };

describe('synthesizeFor (T244)', () => {
  it('calls the provider the bundle names, with the item’s voice and the settings', async () => {
    const p1 = createFixtureTts('p1');
    const p2 = createFixtureTts('p2');
    const r = await synthesizeFor(voice(), { p1, p2 }, req);
    expect(r.ok).toBe(true);
    expect(p1.calls).toHaveLength(1);
    expect(p2.calls).toHaveLength(0);
    expect(p1.calls[0]).toMatchObject({
      text: 'tòkà',
      languageCode: 'zz-synthetic',
      voice: { provider: 'p1', model: 'm1', voiceId: 'v1', style: 'Speak clearly.' },
    });
    expect(p1.calls[0]!.voice).not.toHaveProperty('languageCode');
    expect(p1.calls[0]!.voice).not.toHaveProperty('character');
    await synthesizeFor(voice(), { p1, p2 }, { ...req, voiceKey: 'b' });
    expect(p1.calls[1]!.voice.voiceId).toBe('v2');
    expect(r.ok && r.provenance.provider).toBe('p1');
  });

  it('refuses the TO_CONFIRM voice before any provider call (VOICE_NOT_CONFIRMED)', async () => {
    const p1 = createFixtureTts('p1');
    const tts = voice({ voices: [v('a', 'TO_CONFIRM')] });
    expect(await synthesizeFor(tts, { p1 }, req)).toEqual({
      ok: false,
      error: 'VOICE_NOT_CONFIRMED',
    });
    expect(p1.calls).toHaveLength(0);
  });

  it('refuses a voice key the bundle does not list (VOICE_NOT_FOUND)', async () => {
    const p1 = createFixtureTts('p1');
    expect(await synthesizeFor(voice(), { p1 }, { ...req, voiceKey: 'zz' })).toEqual({
      ok: false,
      error: 'VOICE_NOT_FOUND',
    });
    expect(p1.calls).toHaveLength(0);
  });

  it('refuses a language with provider "none" (NO_TTS_PROVIDER)', async () => {
    const p1 = createFixtureTts('p1');
    const none = ttsConfigSchema.parse({ languageCode: 'zz-synthetic', provider: 'none' });
    expect(await synthesizeFor(none, { p1 }, req)).toEqual({
      ok: false,
      error: 'NO_TTS_PROVIDER',
    });
    expect(p1.calls).toHaveLength(0);
  });

  it('refuses a provider with no adapter given (PROVIDER_NOT_REGISTERED)', async () => {
    expect(await synthesizeFor(voice({ provider: 'p3' }), {}, req)).toEqual({
      ok: false,
      error: 'PROVIDER_NOT_REGISTERED',
    });
  });

  it('refuses text that is not NFC before any provider call', async () => {
    const p1 = createFixtureTts('p1');
    const r = await synthesizeFor(voice(), { p1 }, { ...req, text: 'tòkà' });
    expect(r).toEqual({ ok: false, error: 'TEXT_NOT_NFC' });
    expect(p1.calls).toHaveLength(0);
  });
});

describe('the Yoruba bundle (T244; FR-106)', () => {
  const repoRoot = path.resolve(import.meta.dirname, '../..');
  const read = (rel: string) => JSON.parse(readFileSync(path.join(repoRoot, rel), 'utf8'));

  it('uses the primary R-13 candidate, exactly as evals/tts lists it', () => {
    const { candidates } = read('evals/tts/yo/candidates.json');
    const primary = candidates.find((c: { role: string }) => c.role === 'primary');
    const { languageCode, g2p, ...rest } = read('content/languages/yo/tts.json');
    expect(languageCode).toBe('yo');
    expect(g2p).toBeNull();
    expect(rest).toEqual(primary.tts);
  });

  it('every candidate is a valid tts.json', () => {
    for (const c of read('evals/tts/yo/candidates.json').candidates) {
      expect(ttsConfigSchema.safeParse({ languageCode: 'yo', ...c.tts }).success).toBe(true);
    }
  });

  it('its voices are confirmed: each synthesises through the google adapter', async () => {
    const yo = ttsConfigSchema.parse(read('content/languages/yo/tts.json'));
    const google = createFixtureTts('google');
    for (const voiceKey of ['tola', 'kemi', 'bisi']) {
      const r = await synthesizeFor(yo, { google }, { ...req, voiceKey });
      expect(r.ok).toBe(true);
    }
    expect(google.calls.map((c) => c.voice.voiceId)).toEqual([
      'voice_hnw6tcazuaqa',
      'voice_wmcmaeay74ry',
      'voice_zhc5qgocq71n',
    ]);
  });
});
