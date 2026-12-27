// T247 (TDD): the audio generation cache (research "Audio lifecycle and cost"; FR-082). A clip's
// fingerprint covers the displayed text (NFC), the speech input, the language, the item's assigned
// voice and every shared setting sent to the provider (amended 2026-12-05, FR-106); a provider is
// called only for a new fingerprint. Recorded-fixture providers that count calls.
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

const voice = (key: string, over: Record<string, unknown> = {}) => ({
  key,
  character: `Character ${key}`,
  role: 'fixture',
  voiceId: `v-${key}`,
  design: 'docs/audio/voice-characters.md',
  style: null,
  ...over,
});
/** `over` replaces top-level fields; `a` replaces fields of voice `a`, the one items use here. */
const tts = (over: Record<string, unknown> = {}, a: Record<string, unknown> = {}): TtsConfig =>
  ttsConfigSchema.parse({
    languageCode: 'zz-synthetic',
    provider: 'p1',
    model: 'm1',
    voices: [voice('a', a), voice('b')],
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
  ) => synthesizeCached({ tts: t, voiceKey: 'a', providers: { p1, p2 }, store, text, speechInput });
  return { p1, p2, store, run };
}

describe('clipFingerprint', () => {
  const fp = (t: TtsConfig, text = TEXT, speechInput = textInput as never, voiceKey = 'a') =>
    clipFingerprint({ tts: t, voiceKey, text, speechInput });

  it('is a SHA-256 hex digest, stable for the same input', () => {
    expect(fp(tts())).toMatch(/^[0-9a-f]{64}$/);
    expect(fp(tts())).toBe(fp(tts()));
  });

  it.each([
    ['language', { languageCode: 'zz-beta' }, {}],
    ['provider', { provider: 'p2' }, {}],
    ['model', { model: 'm2' }, {}],
    ['assigned voice ID', {}, { voiceId: 'v-new' }],
    ['assigned voice style', {}, { style: 'Slowly.' }],
    ['speaking rate', { speakingRate: 0.9 }, {}],
    ['pitch', { pitch: 1 }, {}],
    ['sample rate', { sampleRateHz: 44100 }, {}],
    ['phonetic input', { phoneticInput: { supported: true, formats: ['ipa'] } }, {}],
    ['provider settings', { providerSettings: { stability: 0.4 } }, {}],
  ])('changes with the %s', (_name, over, a) => {
    expect(fp(tts(over, a))).not.toBe(fp(tts()));
  });

  it('differs between voices for the same text (FR-106)', () => {
    expect(fp(tts(), TEXT, textInput as never, 'b')).not.toBe(fp(tts()));
  });

  it('does not change with another voice, a new voice, or a character’s name, role or design', () => {
    const base = fp(tts());
    const withOthers = (voices: unknown[]) =>
      ttsConfigSchema.parse({ ...tts(), voices: [voice('a'), ...voices] });
    expect(fp(withOthers([voice('b', { voiceId: 'v-other', style: 'Fast.' })]))).toBe(base);
    expect(fp(withOthers([voice('b'), voice('c')]))).toBe(base);
    expect(fp(tts({}, { character: 'Renamed', role: 'new role', design: 'elsewhere' }))).toBe(base);
    // g2p shapes only the phoneme speech input, which is fingerprinted itself.
    expect(fp(tts({ g2p: { adapter: 'g1', format: 'ipa' } }))).toBe(base);
  });

  it('refuses a voice key the bundle does not list', () => {
    expect(() => fp(tts(), TEXT, textInput as never, 'zz')).toThrow(/voice/);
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

// T300: how a clip was rendered (carrier phrase, lesson style, take) is part of its fingerprint;
// a clip rendered plainly keeps the fingerprint it always had.
describe('clipFingerprint with a render (T300)', () => {
  const fpr = (render?: Parameters<typeof clipFingerprint>[0]['render']) =>
    clipFingerprint({ tts: tts(), voiceKey: 'a', text: TEXT, speechInput: textInput, render });

  it('is unchanged by an empty render', () => {
    expect(fpr({})).toBe(fpr(undefined));
  });

  it('changes with the carrier phrase, the lesson style and the take', () => {
    const all = [
      fpr(undefined),
      fpr({ carrierPhrase: 'la… {word}.' }),
      fpr({ carrierPhrase: 'lo… {word}.' }),
      fpr({ carrierPhrase: 'la… {word}.', lessonStyle: 'Mark every tone.' }),
      fpr({ carrierPhrase: 'la… {word}.', take: { index: 2, of: 3 } }),
      fpr({ carrierPhrase: 'la… {word}.', take: { index: 3, of: 3 } }),
    ];
    expect(new Set(all).size).toBe(all.length);
  });

  it('changes with the pronunciation temperature and language code', () => {
    const f = (pronunciation: object) =>
      clipFingerprint({
        tts: tts({ pronunciation }),
        voiceKey: 'a',
        text: TEXT,
        speechInput: textInput,
      });
    expect(f({ temperature: 0.5 })).not.toBe(f({ temperature: 1 }));
    expect(f({ languageCode: 'zz-ZZ' })).not.toBe(f({}));
  });
});

describe('synthesizeCached with a render (T300)', () => {
  it('speaks the form inside the carrier phrase, with the lesson style', async () => {
    const { p1, store } = setup();
    const r = await synthesizeCached({
      tts: tts(),
      voiceKey: 'a',
      providers: { p1 },
      store,
      text: TEXT,
      speechInput: textInput,
      render: { carrierPhrase: 'la… {word}.', lessonStyle: 'Mark every tone.' },
    });
    expect(r.ok).toBe(true);
    expect(p1.calls[0]).toMatchObject({ text: `la… ${TEXT}.`, lessonStyle: 'Mark every tone.' });
  });

  it('sends no lesson style when the render has none', async () => {
    const { p1, run } = setup();
    await run(tts());
    expect(p1.calls[0]).not.toHaveProperty('lessonStyle');
    expect(p1.calls[0]!.text).toBe(TEXT);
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
    await run(tts({}, { voiceId: 'v2' }));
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
      voiceKey: 'a',
      providers: { p1: failing },
      store,
      text: TEXT,
      speechInput: textInput,
    });
    expect(r).toMatchObject({ ok: false, error: 'PROVIDER_ERROR' });
    expect(
      store.get(clipFingerprint({ tts: tts(), voiceKey: 'a', text: TEXT, speechInput: textInput })),
    ).toBe(undefined);
    const { p1, run } = setup();
    expect(await run(tts({}, { voiceId: 'TO_CONFIRM' }))).toEqual({
      ok: false,
      error: 'VOICE_NOT_CONFIRMED',
    });
    expect(
      await synthesizeCached({
        tts: tts(),
        voiceKey: 'zz',
        providers: { p1 },
        store,
        text: TEXT,
        speechInput: textInput,
      }),
    ).toEqual({ ok: false, error: 'VOICE_NOT_FOUND' });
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
