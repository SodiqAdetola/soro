// T244 (TDD): synthesis is routed by the bundle's `tts.json`, never by code
// (contracts/language-bundle.md "tts.json"). Recorded-fixture providers only; no network.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createFixtureTts } from '@soro/ai';
import { ttsConfigSchema, type TtsConfig } from '@soro/content-schema';
import { describe, expect, it } from 'vitest';
import { synthesizeFor } from '../src/lib/tts.ts';

const voice = (over: Record<string, unknown> = {}): TtsConfig =>
  ttsConfigSchema.parse({
    languageCode: 'zz-synthetic',
    provider: 'p1',
    model: 'm1',
    voiceName: 'v1',
    voiceLocale: 'en-US',
    styleInstruction: null,
    speakingRate: 1,
    pitch: 0,
    sampleRateHz: 24000,
    phoneticInput: { supported: false, formats: [] },
    g2p: null,
    ...over,
  });

const req = { text: 'tòkà', speechInput: { kind: 'text' as const } };

describe('synthesizeFor (T244)', () => {
  it('calls the provider the bundle names, with the voice settings', async () => {
    const p1 = createFixtureTts('p1');
    const p2 = createFixtureTts('p2');
    const r = await synthesizeFor(voice(), { p1, p2 }, req);
    expect(r.ok).toBe(true);
    expect(p1.calls).toHaveLength(1);
    expect(p2.calls).toHaveLength(0);
    expect(p1.calls[0]).toMatchObject({
      text: 'tòkà',
      languageCode: 'zz-synthetic',
      voice: { provider: 'p1', model: 'm1', voiceName: 'v1' },
    });
    expect(p1.calls[0]!.voice).not.toHaveProperty('languageCode');
    expect(r.ok && r.provenance.provider).toBe('p1');
  });

  it('refuses the TO_CONFIRM voice before any provider call (VOICE_NOT_CONFIRMED)', async () => {
    const p1 = createFixtureTts('p1');
    const r = await synthesizeFor(voice({ voiceName: 'TO_CONFIRM' }), { p1 }, req);
    expect(r).toEqual({ ok: false, error: 'VOICE_NOT_CONFIRMED' });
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

describe('the Yoruba bundle (T244)', () => {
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

  it('its voice is still to be confirmed, so it cannot be synthesised yet', async () => {
    const yo = ttsConfigSchema.parse(read('content/languages/yo/tts.json'));
    const google = createFixtureTts('google');
    expect(await synthesizeFor(yo, { google }, req)).toEqual({
      ok: false,
      error: 'VOICE_NOT_CONFIRMED',
    });
    expect(google.calls).toHaveLength(0);
  });
});
