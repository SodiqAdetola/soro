// `soro tts smoke` (T245 follow-up; approved by the maintainer 2026-12-05): a one-off listening check
// of a language's voices before any course clip is made.
//
//   soro tts smoke --language <code> --words <w,…> --out <dir>
//                  [--reference <script> | --reference-file <file>] [--reference-dir <dir>]
//                  [--record-fixture <file>]
//
// Speaks every word in every voice of the bundle's `tts.json` (in its order), and optionally a
// reference script once per voice (the reference clips kept for recreating designed voices; T299).
// Calls go through the generation cache, so a repeated run costs nothing, and through the
// `tts.synthesize` budget: checked before each call with the adapter's estimate, every call logged.
// Provider audio is never written inside this public repository. `--record-fixture` saves the first
// real response for the adapter's tests, with its audio replaced by a short tone (provider audio
// stays private); `<out>/responses.jsonl` keeps every response's usage, without the audio.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createBudgetGuard } from '@soro/ai';
import { TTS_NO_PROVIDER, ttsVoiceFor, ttsVoicesOf } from '@soro/content-schema';
import { fsClipStore, synthesizeCached } from '../lib/audio-cache.ts';
import { costLogPath, jsonlCostLog, loadBudgetLimits } from '../lib/ai.ts';
import { loadBundle } from '../lib/bundle.ts';
import { failed, UsageError, type Command, type Context, type Outcome } from '../lib/command.ts';
import { contentRoot, isInside } from '../lib/paths.ts';
import type { TtsProviders } from '../lib/tts.ts';
import { envTtsProviders, TTS_TASK } from './synthesize.ts';

export type TtsSmokeDeps = {
  providers: (ctx: Context, hooks: { onResponse: (body: unknown) => void }) => TtsProviders;
  now: () => Date;
};

const iso = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');

/** 0.4 s of a 220 Hz tone, 16-bit mono at `rate`: raw PCM, or as a WAV. Stands in for provider
 * audio in fixtures. */
function tone(rate: number, asWav: boolean): Buffer {
  const n = Math.round(rate * 0.4);
  const pcm = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    pcm.writeInt16LE(Math.round(3000 * Math.sin((2 * Math.PI * 220 * i) / rate)), i * 2);
  }
  if (!asWav) return pcm;
  const head = Buffer.alloc(44);
  head.write('RIFF', 0, 'ascii');
  head.writeUInt32LE(36 + pcm.length, 4);
  head.write('WAVEfmt ', 8, 'ascii');
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36, 'ascii');
  head.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([head, pcm]);
}

/** A tone in the same format as `mimeType`, base64. */
export const toneFor = (mimeType: string) => {
  const m = mimeType.toLowerCase();
  const rate = Number(/rate=(\d+)/.exec(m)?.[1] ?? 24000);
  return tone(rate, !(m.startsWith('audio/l16') || m.startsWith('audio/pcm'))).toString('base64');
};

/** A copy of a generateContent response with each audio part's base64 `data` replaced by
 * `replace(data, mimeType)`. */
export function mapAudio(
  body: unknown,
  replace: (data: string, mimeType: string) => string,
): unknown {
  const b = structuredClone(body) as {
    candidates?: {
      content?: { parts?: { inlineData?: { mimeType?: unknown; data?: unknown } }[] };
    }[];
  };
  for (const c of b.candidates ?? []) {
    for (const p of c.content?.parts ?? []) {
      const d = p.inlineData;
      if (d && typeof d.data === 'string') {
        d.data = replace(d.data, typeof d.mimeType === 'string' ? d.mimeType : '');
      }
    }
  }
  return b;
}

/** A file-name-safe form of a short text: NFC, spaces to hyphens, path characters removed. */
export const slug = (s: string) =>
  s
    .normalize('NFC')
    .trim()
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/[.,;!?]+$/u, '')
    .replace(/\s+/g, '-')
    .slice(0, 40);

export function ttsSmokeCommand(deps: TtsSmokeDeps): Command {
  return {
    name: 'tts smoke',
    summary:
      'Speak a few words (and a reference script) in every voice of a language, for listening checks.',
    usage:
      'soro tts smoke --language <code> --words <w,…> --out <dir> [--reference <script> | --reference-file <file>] [--reference-dir <dir>] [--record-fixture <file>] [--env dev|prod] [--cache <dir>] [--content <dir>]',
    options: {
      language: { type: 'string' },
      words: { type: 'string' },
      out: { type: 'string' },
      reference: { type: 'string' },
      'reference-file': { type: 'string' },
      'reference-dir': { type: 'string' },
      'record-fixture': { type: 'string' },
      env: { type: 'string' },
      cache: { type: 'string' },
      content: { type: 'string' },
    },
    async run(values, ctx): Promise<Outcome> {
      if (typeof values.language !== 'string') throw new UsageError('--language is required');
      if (typeof values.words !== 'string' || !values.words.trim()) {
        throw new UsageError('--words is required');
      }
      if (typeof values.out !== 'string') throw new UsageError('--out is required');
      // A file keeps the script exact: shells and pnpm can escape characters such as "!".
      const reference = (
        typeof values['reference-file'] === 'string'
          ? readFileSync(path.resolve(values['reference-file']), 'utf8')
          : typeof values.reference === 'string'
            ? values.reference
            : ''
      )
        .normalize('NFC')
        .trim();
      if (reference && typeof values['reference-dir'] !== 'string') {
        throw new UsageError('--reference needs --reference-dir');
      }
      const env = (values.env as string | undefined) ?? 'dev';
      if (env !== 'dev' && env !== 'prod') throw new UsageError('--env must be dev or prod');
      const words = values.words
        .split(',')
        .map((w) => w.normalize('NFC').trim())
        .filter(Boolean);

      // Provider audio is private: never inside this public repository.
      const repo = path.resolve(ctx.repoRoot);
      const out = path.resolve(values.out);
      const refDir = reference ? path.resolve(values['reference-dir'] as string) : undefined;
      for (const dir of [out, refDir]) {
        if (dir && isInside(dir, repo)) {
          return failed('PUBLIC_REPOSITORY', `${dir} is inside this public repository`);
        }
      }

      const bundle = loadBundle(contentRoot(values, ctx), values.language);
      if (!bundle.ok) return failed('BUNDLE_INVALID', values.language);
      const tts = bundle.value.tts;
      if (tts.provider === TTS_NO_PROVIDER) {
        return failed('NO_TTS_PROVIDER', `${values.language} has tts.json provider "none"`);
      }

      const responses: unknown[] = [];
      const providers = deps.providers(ctx, { onResponse: (b) => responses.push(b) });
      const adapter = Object.hasOwn(providers, tts.provider) ? providers[tts.provider] : undefined;
      if (!adapter) {
        return failed(
          'PROVIDER_NOT_REGISTERED',
          `no ${tts.provider} adapter: a live run needs AI_LIVE=1 and GEMINI_API_KEY`,
        );
      }
      // The budget is checked only when the cache misses and a call is about to be made.
      const guarded = (estimate: number): TtsProviders => ({
        [tts.provider]: {
          synthesize: async (req) => {
            const allowed = await budget.check(TTS_TASK, estimate);
            if (!allowed.ok) return { ok: false, error: 'BUDGET_EXCEEDED' };
            return adapter.synthesize(req);
          },
        },
      });
      const now = deps.now();
      const budget = createBudgetGuard({
        limits: loadBudgetLimits(ctx),
        log: jsonlCostLog(costLogPath(ctx)),
        env,
        now: deps.now,
      });
      const store = fsClipStore(
        path.resolve(
          typeof values.cache === 'string'
            ? values.cache
            : (ctx.env.SORO_AUDIO_CACHE ?? path.join(ctx.homeDir, '.soro', 'audio-cache')),
        ),
      );
      mkdirSync(out, { recursive: true });
      const responsesFile = path.join(out, 'responses.jsonl');
      let recorded = typeof values['record-fixture'] !== 'string';

      const jobs = ttsVoicesOf(tts).flatMap((v) => [
        ...words.map((text, i) => ({
          voice: v,
          text,
          file: path.join(out, v.key, `${String(i + 1).padStart(2, '0')}-${slug(text)}.wav`),
        })),
        ...(reference && refDir
          ? [{ voice: v, text: reference, file: path.join(refDir, v.key, 'reference.wav') }]
          : []),
      ]);

      const clips: {
        voice: string;
        text: string;
        file: string;
        reused: boolean;
        costUsd: number;
      }[] = [];
      for (const job of jobs) {
        const voice = ttsVoiceFor(tts, job.voice.key)!;
        const estimate = adapter.estimateCostUsd?.({ text: job.text, voice }) ?? 0;
        const before = responses.length;
        const r = await synthesizeCached({
          tts,
          voiceKey: job.voice.key,
          providers: guarded(estimate),
          store,
          text: job.text,
          speechInput: { kind: 'text' },
        });
        if (!r.ok) {
          return {
            ...failed(r.error, `${job.voice.key}: ${job.text}${r.detail ? `: ${r.detail}` : ''}`),
            data: { clips },
          };
        }
        if (!r.reused) {
          await budget.record({
            requestId: r.clip.provenance.requestId,
            task: TTS_TASK,
            provider: r.clip.provenance.provider,
            model: r.clip.provenance.model,
            costUsd: r.clip.provenance.costUsd,
            latencyMs: r.clip.provenance.latencyMs,
            env,
            at: iso(now),
            actor: 'tools',
            clipFingerprint: r.clip.fingerprint,
            characters: r.clip.characters,
          });
        }
        for (const body of responses.slice(before)) {
          const usageOnly = mapAudio(body, (d) => `<${d.length} base64 characters omitted>`);
          appendFileSync(
            responsesFile,
            JSON.stringify({ voice: job.voice.key, text: job.text, response: usageOnly }) + '\n',
          );
          if (!recorded) {
            const fixture = {
              $comment: `Recorded from a real ${tts.provider} response on ${iso(now)} (soro tts smoke: "${job.text}", voice ${job.voice.key}). The audio is replaced by a 0.4 s tone in the same format: provider audio never goes in this public repository.`,
              ...(mapAudio(body, (_d, mimeType) => toneFor(mimeType)) as object),
            };
            const file = path.resolve(values['record-fixture'] as string);
            mkdirSync(path.dirname(file), { recursive: true });
            writeFileSync(file, JSON.stringify(fixture, null, 2) + '\n');
            recorded = true;
          }
        }
        mkdirSync(path.dirname(job.file), { recursive: true });
        writeFileSync(job.file, r.clip.audio);
        clips.push({
          voice: job.voice.key,
          text: job.text,
          file: job.file,
          reused: r.reused,
          costUsd: r.reused ? 0 : r.clip.provenance.costUsd,
        });
      }
      const totalCostUsd = clips.reduce((s, c) => s + c.costUsd, 0);
      return {
        ok: true,
        data: { clips, calls: clips.filter((c) => !c.reused).length, totalCostUsd },
        errors: [],
        warnings: [],
      };
    },
  };
}

export const defaultTtsSmokeDeps = (): TtsSmokeDeps => ({
  providers: (ctx, hooks) => envTtsProviders(ctx, (u, i) => fetch(u, i), hooks),
  now: () => new Date(),
});
