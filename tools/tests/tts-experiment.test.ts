// T301 (TDD): `soro tts experiment`, a listening experiment for the pronunciation settings (T300).
// Every voice × variant × item: words as trimmed carrier clips, sentences whole, where a variant
// replaces the bundle's `pronunciation` block. Fake providers only: no network, no paid call.
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AiResult, SynthesizedAudio, TextToSpeech } from '@soro/ai';
import { describe, expect, it } from 'vitest';
import { main, type Io } from '../src/cli.ts';
import { ttsExperimentCommand, type TtsExperimentDeps } from '../src/commands/tts-experiment.ts';
import { budgetsFor, tempRepo } from './helpers/ai.ts';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const RATE = 24000;
const W1 = 'בָּכ'.normalize('NFC');
const W2 = 'כּפָ'.normalize('NFC');
const S1 = 'בָּככּפָ פבָּ'.normalize('NFC');

function wavOf(segs: [number, number][]): Uint8Array {
  const out: number[] = [];
  for (const [sec, amp] of segs) {
    for (let i = 0; i < Math.round(sec * RATE); i++) {
      out.push(Math.round(amp * 20000 * Math.sin((2 * Math.PI * 200 * i) / RATE)));
    }
  }
  const data = Buffer.from(Int16Array.from(out).buffer);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'ascii');
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVEfmt ', 8, 'ascii');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36, 'ascii');
  h.writeUInt32LE(data.length, 40);
  return new Uint8Array(Buffer.concat([h, data]));
}

const VARIANTS = {
  variants: [
    {
      key: 'A',
      description: 'carrier, no style, t=1',
      pronunciation: { carrierPhrase: 'la… {word}.', temperature: 1 },
    },
    {
      key: 'B',
      description: 'carrier + style, t=1',
      pronunciation: {
        carrierPhrase: 'la… {word}.',
        lessonStyle: 'Mark every tone.',
        temperature: 1,
      },
    },
    {
      key: 'D',
      description: 'B + language code',
      pronunciation: {
        carrierPhrase: 'la… {word}.',
        lessonStyle: 'Mark every tone.',
        temperature: 1,
        languageCode: 'zz-ZZ',
      },
    },
  ],
};

function setup(
  opts: {
    estimateUsd?: number;
    refuseLanguageCode?: boolean;
    audioFor?: (text: string) => Uint8Array;
    variants?: unknown;
  } = {},
) {
  const root = tempRepo({ budgets: budgetsFor('tts.synthesize') });
  const out = mkdtempSync(path.join(tmpdir(), 'soro-experiment-'));
  const fixtures = mkdtempSync(path.join(tmpdir(), 'soro-fixtures-'));
  const variantsFile = path.join(out, '..', `variants-${path.basename(out)}.json`);
  writeFileSync(variantsFile, JSON.stringify(opts.variants ?? VARIANTS));
  const sentencesFile = path.join(out, '..', `sentences-${path.basename(out)}.txt`);
  writeFileSync(sentencesFile, `${S1}\n`);
  const calls: Json[] = [];
  const responses: unknown[] = [];
  const errorBodies: unknown[] = [];
  let hooks: {
    onResponse?: (b: unknown) => void;
    onErrorResponse?: (s: number, b: string) => void;
  } = {};
  const google: TextToSpeech = {
    async synthesize(req): Promise<AiResult<SynthesizedAudio>> {
      calls.push(JSON.parse(JSON.stringify(req)));
      if (opts.refuseLanguageCode && req.voice.speechLanguageCode) {
        const body = JSON.stringify({ error: { code: 400, message: 'Unsupported language code' } });
        hooks.onErrorResponse?.(400, body);
        return {
          ok: false,
          error: 'PROVIDER_ERROR',
          detail: 'HTTP 400: Unsupported language code',
        };
      }
      const audio = (
        opts.audioFor ??
        ((t: string) =>
          t.startsWith('la… ')
            ? wavOf([
                [0.6, 0.5],
                [0.35, 0],
                [0.4, 0.5],
              ])
            : wavOf([[0.9, 0.5]]))
      )(req.text);
      hooks.onResponse?.({
        candidates: [
          {
            content: {
              parts: [
                {
                  inlineData: {
                    mimeType: 'audio/wav',
                    data: Buffer.from(audio).toString('base64'),
                  },
                },
              ],
            },
          },
        ],
        usageMetadata: { promptTokenCount: 5 },
      });
      return {
        ok: true,
        value: {
          audio,
          mimeType: 'audio/wav',
          sampleRateHz: RATE,
          characters: [...req.text].length,
        },
        provenance: {
          provider: 'google',
          model: req.voice.model,
          requestId: `r${calls.length}`,
          timestamp: '2026-12-26T12:00:00Z',
          costUsd: 0.001,
          latencyMs: 5,
        },
      };
    },
    estimateCostUsd: () => opts.estimateUsd ?? 0.002,
  };
  const deps: TtsExperimentDeps = {
    providers: (_ctx, h) => {
      hooks = h;
      return { google };
    },
    now: () => new Date('2026-12-26T12:00:00Z'),
  };
  const env = {
    SORO_COST_LOG: path.join(root, 'cost.jsonl'),
    SORO_AUDIO_CACHE: path.join(root, 'clips'),
  };
  const lines: string[] = [];
  const io: Io = { out: (s) => lines.push(s), err: () => {} };
  const run = (args: string[] = []) =>
    main(
      [
        'tts',
        'experiment',
        '--language',
        'zz-synthetic',
        '--words',
        `${W1},${W2}`,
        '--sentences-file',
        sentencesFile,
        '--variants',
        variantsFile,
        '--out',
        out,
        ...args,
        '--json',
      ],
      { repoRoot: root, env, homeDir: root },
      io,
      [ttsExperimentCommand(deps)],
    );
  const result = () => JSON.parse(lines.at(-1)!) as { ok: boolean; data?: Json; errors: Json[] };
  const results = () => JSON.parse(readFileSync(path.join(out, 'results.json'), 'utf8')) as Json;
  return { root, out, fixtures, calls, responses, errorBodies, run, result, results };
}

describe('soro tts experiment (T301)', () => {
  it('makes voice_variant_item.wav for every voice, variant and item', async () => {
    const s = setup();
    expect(await s.run()).toBe(0);
    const files = readdirSync(s.out)
      .filter((f) => f.endsWith('.wav'))
      .sort();
    // 2 voices × 3 variants × (2 words + 1 sentence)
    expect(files).toHaveLength(18);
    expect(files).toContain(`zz-a_A_${W1}.wav`);
    expect(files).toContain(`zz-b_D_${S1.replace(' ', '-')}.wav`);
    // Untrimmed carrier clips are kept beside them, for checking the cut.
    expect(readdirSync(path.join(s.out, 'full'))).toHaveLength(12);
    expect(s.calls).toHaveLength(18);
  });

  it('speaks words in the carrier and trims them; sentences whole', async () => {
    const s = setup();
    await s.run();
    const word = s.calls.find((c) => c.text === `la… ${W1}.`);
    expect(word).toBeDefined();
    expect(s.calls.filter((c) => c.text === S1)).toHaveLength(6);
    const r = s.results();
    const clip = r.clips.find(
      (c: Json) => c.voice === 'zz-a' && c.variant === 'A' && c.item === W1,
    );
    expect(clip).toMatchObject({ kind: 'word', spoken: `la… ${W1}.`, trim: { cutSec: 0.91 } });
    const trimmedBytes = readFileSync(path.join(s.out, clip.file)).length;
    expect((trimmedBytes - 44) / 2).toBe(Math.round((1.35 - 0.91) * RATE));
    const sentence = r.clips.find(
      (c: Json) => c.voice === 'zz-a' && c.variant === 'A' && c.item === S1,
    );
    expect(sentence).toMatchObject({ kind: 'sentence', spoken: S1 });
    expect(sentence).not.toHaveProperty('trim');
  });

  it('sends the lesson style, temperature and language code only in the variants that set them', async () => {
    const s = setup();
    await s.run();
    const byVariant = (temperatureOrCode: (c: Json) => boolean) =>
      s.calls.filter(temperatureOrCode);
    expect(byVariant((c) => c.lessonStyle === 'Mark every tone.')).toHaveLength(12);
    expect(byVariant((c) => c.voice.speechLanguageCode === 'zz-ZZ')).toHaveLength(6);
    expect(s.calls.every((c) => c.voice.temperature === 1)).toBe(true);
  });

  it('skips a variant whose language code the API refuses, and says so', async () => {
    const s = setup({ refuseLanguageCode: true });
    expect(await s.run()).toBe(0);
    const r = s.result();
    expect(r.data!.rejectedVariants).toEqual([
      { variant: 'D', detail: 'HTTP 400: Unsupported language code' },
    ]);
    // One refused call, then the variant is skipped for every voice.
    expect(s.calls.filter((c) => c.voice.speechLanguageCode)).toHaveLength(1);
    expect(readdirSync(s.out).filter((f) => f.includes('_D_'))).toHaveLength(0);
  });

  it('records fixtures: a lesson-style response, a refused language code, carrier envelopes', async () => {
    const s = setup({ refuseLanguageCode: true });
    expect(await s.run(['--record-fixtures', s.fixtures])).toBe(0);
    const lesson = JSON.parse(
      readFileSync(path.join(s.fixtures, 'google-tts/response-lesson-recorded.json'), 'utf8'),
    );
    expect(lesson.$comment).toContain('tone');
    // The audio is replaced by a tone: provider audio never goes in the public repository.
    const data = lesson.candidates[0].content.parts[0].inlineData.data as string;
    expect(Buffer.from(data, 'base64').length).toBe(44 + 0.4 * RATE * 2);
    expect(
      JSON.parse(
        readFileSync(path.join(s.fixtures, 'google-tts/error-400-language-code.json'), 'utf8'),
      ),
    ).toMatchObject({ error: { code: 400 } });
    const envelopes = readdirSync(path.join(s.fixtures, 'carrier-trim'));
    // The first variant's word clips, per voice.
    expect(envelopes.sort()).toEqual(
      [`zz-a_A_${W1}.json`, `zz-a_A_${W2}.json`, `zz-b_A_${W1}.json`, `zz-b_A_${W2}.json`].sort(),
    );
    const env = JSON.parse(
      readFileSync(path.join(s.fixtures, 'carrier-trim', envelopes[0]!), 'utf8'),
    );
    expect(env).toMatchObject({ sampleRateHz: RATE, frameMs: 10, expected: { cutSec: 0.91 } });
  });

  it('stops before a call that could take the run past --max-usd', async () => {
    const s = setup({ estimateUsd: 0.01 });
    expect(await s.run(['--max-usd', '0.025'])).not.toBe(0);
    const r = s.result();
    expect(r.errors[0]).toMatchObject({ code: 'MAX_COST_REACHED' });
    // Each call costs $0.001 and is estimated at $0.01: it stops once spent + estimate > $0.025.
    expect(s.calls.length).toBeLessThan(18);
    expect(r.data!.totalCostUsd).toBeLessThanOrEqual(0.025);
  });

  it('a word with no clear pause keeps only its full clip, recorded for review', async () => {
    const s = setup({ audioFor: () => wavOf([[1.2, 0.5]]) });
    expect(await s.run()).toBe(0);
    const clip = s.results().clips.find((c: Json) => c.item === W1);
    expect(clip).toMatchObject({ kind: 'word', reason: 'NO_CLEAR_PAUSE' });
    expect(clip.file).toBeUndefined();
    expect(existsSync(path.join(s.out, clip.fullFile))).toBe(true);
  });

  it('flags clips much longer than their text (CLIP_TOO_LONG)', async () => {
    const s = setup({ audioFor: () => wavOf([[12, 0.5]]) });
    expect(await s.run()).toBe(0);
    const clips = s.results().clips as Json[];
    expect(clips.every((c) => c.flag === 'CLIP_TOO_LONG')).toBe(true);
    expect(s.result().data!.flagged).toBe(18);
  });

  it('flags nothing when the clips fit their text', async () => {
    const s = setup();
    await s.run();
    expect(s.result().data!.flagged).toBe(0);
  });

  it('a second run costs nothing (the generation cache)', async () => {
    const s = setup();
    await s.run();
    const n = s.calls.length;
    await s.run();
    expect(s.calls.length).toBe(n);
    expect(s.result().data!.totalCostUsd).toBe(0);
  });

  it('refuses text that is not the NFC form with the profile’s marks, before any call', async () => {
    const s = setup();
    expect(await s.run(['--words', `${W1}̃`])).not.toBe(0);
    expect(s.result().errors[0]).toMatchObject({ code: 'TEXT_NOT_APPROVED_FORM' });
    expect(s.calls).toHaveLength(0);
  });

  it('refuses an output folder inside this repository', async () => {
    const s = setup();
    expect(await s.run(['--out', path.join(s.root, 'evals/x')])).not.toBe(0);
    expect(s.result().errors[0]).toMatchObject({ code: 'PUBLIC_REPOSITORY' });
  });

  it('refuses an invalid variant before any call', async () => {
    const s = setup({
      variants: { variants: [{ key: 'A', description: 'x', pronunciation: { takes: 0 } }] },
    });
    expect(await s.run()).not.toBe(0);
    expect(s.result().errors[0]).toMatchObject({ code: 'VARIANT_INVALID' });
    expect(s.calls).toHaveLength(0);
  });
});
