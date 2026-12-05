// T244: the recorded-fixture text-to-speech provider. It never touches the network, counts its
// calls, and returns the same audio for the same request and different audio for another voice.
import { describe, expect, it } from 'vitest';
import { createFixtureTts } from '../src/providers/fixture/tts.ts';
import type { TtsVoiceConfig } from '../src/interfaces.ts';

const voice = (over: Partial<TtsVoiceConfig> = {}): TtsVoiceConfig => ({
  provider: 'p1',
  model: 'm1',
  voiceName: 'v1',
  voiceLocale: 'en-US',
  styleInstruction: null,
  speakingRate: 1,
  pitch: 0,
  sampleRateHz: 24000,
  phoneticInput: { supported: false, formats: [] },
  ...over,
});
const req = (over: Partial<TtsVoiceConfig> = {}) => ({
  text: 'tòkà',
  speechInput: { kind: 'text' as const },
  languageCode: 'zz-synthetic',
  voice: voice(over),
});

describe('createFixtureTts', () => {
  it('returns a WAV master at the voice sample rate, with provenance, and counts calls', async () => {
    const p = createFixtureTts('p1');
    const r = await p.synthesize(req());
    if (!r.ok) throw new Error(r.error);
    expect(r.value.mimeType).toBe('audio/wav');
    expect(r.value.sampleRateHz).toBe(24000);
    expect(r.value.characters).toBe(4);
    expect(new TextDecoder().decode(r.value.audio.slice(0, 4))).toBe('RIFF');
    expect(r.provenance).toMatchObject({ provider: 'p1', model: 'm1', costUsd: 0 });
    expect(p.calls).toHaveLength(1);
  });

  it('is deterministic per request, and differs by voice', async () => {
    const p = createFixtureTts('p1');
    const a = await p.synthesize(req());
    const b = await p.synthesize(req());
    const c = await p.synthesize(req({ voiceName: 'v2' }));
    if (!a.ok || !b.ok || !c.ok) throw new Error('failed');
    expect(b.value.audio).toEqual(a.value.audio);
    expect(c.value.audio).not.toEqual(a.value.audio);
  });

  it('returns a recorded failure when asked to', async () => {
    const p = createFixtureTts('p1', { fail: 'PROVIDER_ERROR' });
    expect(await p.synthesize(req())).toEqual({ ok: false, error: 'PROVIDER_ERROR' });
  });
});
