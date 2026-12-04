// T247 (TDD): the audio generation cache (research "Audio lifecycle and cost"; FR-082). A clip's
// fingerprint covers the displayed text (NFC), the speech input and every `tts.json` setting; a
// provider is called only for a new fingerprint. Recorded-fixture providers that count calls.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createFixtureTts } from '@soro/ai';
import { generateSecretKey, ttsConfigSchema, type TtsConfig } from '@soro/content-schema';
import { describe, expect, it } from 'vitest';
import { buildPacks } from '../src/commands/pack-build.ts';
import {
  clipFingerprint,
  fsClipStore,
  memoryClipStore,
  synthesizeCached,
} from '../src/lib/audio-cache.ts';
import { defaultCourse, writeCourse } from './helpers/course.ts';

const repoRoot = path.resolve(import.meta.dirname, '../..');

const tts = (over: Record<string, unknown> = {}): TtsConfig =>
  ttsConfigSchema.parse({
    languageCode: 'zz-synthetic',
    provider: 'p1',
    model: 'm1',
    voiceName: 'v1',
    voiceLocale: 'und',
    styleInstruction: null,
    speakingRate: 1,
    pitch: 0,
    sampleRateHz: 24000,
    phoneticInput: { supported: false, formats: [] },
    g2p: null,
    ...over,
  });

const TEXT = 'אב'; // a made-up synthetic-language form
const textInput = { kind: 'text' as const };

function setup(store = memoryClipStore()) {
  const p1 = createFixtureTts('p1');
  const p2 = createFixtureTts('p2');
  const run = (
    t: TtsConfig,
    text = TEXT,
    speechInput: Parameters<typeof clipFingerprint>[0]['speechInput'] = textInput,
  ) => synthesizeCached({ tts: t, providers: { p1, p2 }, store, text, speechInput });
  return { p1, p2, store, run };
}

describe('clipFingerprint', () => {
  const fp = (t: TtsConfig, text = TEXT, speechInput = textInput as never) =>
    clipFingerprint({ tts: t, text, speechInput });

  it('is a SHA-256 hex digest, stable for the same input', () => {
    expect(fp(tts())).toMatch(/^[0-9a-f]{64}$/);
    expect(fp(tts())).toBe(fp(tts()));
  });

  it.each([
    ['provider', { provider: 'p2' }],
    ['model', { model: 'm2' }],
    ['voice name', { voiceName: 'v2' }],
    ['voice locale', { voiceLocale: 'en-GB' }],
    ['style instruction', { styleInstruction: 'Slowly.' }],
    ['speaking rate', { speakingRate: 0.9 }],
    ['pitch', { pitch: 1 }],
    ['sample rate', { sampleRateHz: 44100 }],
    ['phonetic input', { phoneticInput: { supported: true, formats: ['ipa'] } }],
    ['g2p', { g2p: { adapter: 'g1', format: 'ipa' } }],
    ['provider settings', { providerSettings: { stability: 0.4 } }],
  ])('changes with the %s', (_name, over) => {
    expect(fp(tts(over))).not.toBe(fp(tts()));
  });

  it('changes with the text and the speech input', () => {
    expect(fp(tts(), 'אג')).not.toBe(fp(tts()));
    expect(fp(tts(), TEXT, { kind: 'phonemes', format: 'ipa', value: 'ab' } as never)).not.toBe(
      fp(tts()),
    );
  });

  it('ignores whitespace-only and NFC-only differences in the displayed text', () => {
    const t = tts();
    expect(fp(t, 'bàṣọ́')).toBe(fp(t, ' bàṣọ́  '));
    expect(fp(t, 'test  word')).toBe(fp(t, 'test word'));
  });
});

describe('synthesizeCached', () => {
  it('the same item twice makes one provider call', async () => {
    const { p1, run } = setup();
    const a = await run(tts());
    const b = await run(tts());
    expect(a.ok && b.ok).toBe(true);
    expect(p1.calls).toHaveLength(1);
    expect(a.ok && a.reused).toBe(false);
    expect(b.ok && b.reused).toBe(true);
    expect(b.ok && a.ok && b.clip.fingerprint).toBe(a.ok && a.clip.fingerprint);
  });

  it('a second lesson using the same form makes none (one clip per form, FR-082)', async () => {
    const { p1, run } = setup();
    await run(tts()); // lesson 1
    const before = p1.calls.length;
    await run(tts(), ` ${TEXT} `); // lesson 2: the same form, laid out differently
    expect(p1.calls.length).toBe(before);
  });

  it('a changed setting, voice, provider or speech input makes a new clip', async () => {
    const { p1, p2, run } = setup();
    await run(tts());
    await run(tts({ speakingRate: 0.8 }));
    await run(tts({ voiceName: 'v2' }));
    await run(tts({ provider: 'p2' }));
    await run(tts(), TEXT, { kind: 'phonemes', format: 'ipa', value: 'ab' });
    expect(p1.calls).toHaveLength(4);
    expect(p2.calls).toHaveLength(1);
  });

  it('keeps clips between runs in a directory store', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'soro-clips-'));
    const first = setup(fsClipStore(dir));
    const a = await first.run(tts());
    const second = setup(fsClipStore(dir));
    const b = await second.run(tts());
    expect(second.p1.calls).toHaveLength(0);
    expect(a.ok && b.ok && Buffer.from(b.clip.audio).equals(Buffer.from(a.clip.audio))).toBe(true);
    expect(b.ok && b.clip.provenance.provider).toBe('p1');
  });

  it('stores nothing when the provider fails, and passes refusals through', async () => {
    const store = memoryClipStore();
    const failing = createFixtureTts('p1', { fail: 'PROVIDER_ERROR' });
    const r = await synthesizeCached({
      tts: tts(),
      providers: { p1: failing },
      store,
      text: TEXT,
      speechInput: textInput,
    });
    expect(r).toMatchObject({ ok: false, error: 'PROVIDER_ERROR' });
    expect(store.get(clipFingerprint({ tts: tts(), text: TEXT, speechInput: textInput }))).toBe(
      undefined,
    );
    const { p1, run } = setup();
    expect(await run(tts({ voiceName: 'TO_CONFIRM' }))).toEqual({
      ok: false,
      error: 'VOICE_NOT_CONFIRMED',
    });
    expect(p1.calls).toHaveLength(0);
  });

  it('a full pack rebuild makes zero provider calls (pack build only reads clips)', async () => {
    const { p1, run } = setup();
    await run(tts());
    const before = p1.calls.length;
    const courseDir = writeCourse(defaultCourse());
    const opts = {
      courseDir,
      outDir: mkdtempSync(path.join(tmpdir(), 'soro-packs-')),
      env: 'dev' as const,
      signingKey: { keyId: 'dev-test', secretKey: generateSecretKey() },
      contentRoot: path.join(repoRoot, 'content'),
      fixturesRoot: path.join(repoRoot, 'content/fixtures'),
      spineFile: path.join(repoRoot, 'content/fixtures/spine/spine.json'),
      now: () => new Date('2026-11-28T12:00:00Z'),
    };
    expect((await buildPacks(opts)).ok).toBe(true);
    expect((await buildPacks(opts)).ok).toBe(true);
    expect(p1.calls.length).toBe(before);
    // And it cannot reach a provider: it imports neither synthesis nor the cache.
    const src = readFileSync(path.join(repoRoot, 'tools/src/commands/pack-build.ts'), 'utf8');
    expect(src).not.toMatch(/audio-cache|lib\/tts|synthesize|TextToSpeech/);
  });
});
