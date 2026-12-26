// `soro tts experiment` (T301; the maintainer, 2026-12-26): a listening experiment for the
// pronunciation settings (T300), before they are chosen for a language.
//
//   soro tts experiment --language <code> --variants <file> --out <dir>
//                       [--words <w,…>] [--sentences-file <file>] [--max-usd <n>]
//                       [--record-fixtures <dir>] [--env dev|prod] [--cache <dir>] [--content <dir>]
//
// The variants file is `{ "variants": [{ "key", "description", "pronunciation" }] }`; each variant
// replaces the bundle's `pronunciation` block. For every voice × variant × item, words are spoken
// inside the variant's carrier phrase and trimmed at the pause (`carrier-trim.ts`), with the
// untrimmed clip kept in `full/`; sentences (one a line) are spoken whole. Files are
// `<voice>_<variant>_<item>.wav`, uncompressed. Every text passes the text gate first. Calls go
// through the generation cache and the `tts.synthesize` budget, paced by the adapter, and the run
// stops before a call whose estimate could take it past `--max-usd` (default $0.25). A variant
// whose speech language code the provider refuses (HTTP 400) is skipped and reported. Provider
// audio is never written inside this public repository; `--record-fixtures` writes, for this
// repository's tests, a lesson-style response with its audio replaced by a tone, a refused
// language code's error body, and the 10 ms energy envelopes of the first variant's word clips.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createBudgetGuard } from '@soro/ai';
import {
  ttsConfigSchema,
  TTS_NO_PROVIDER,
  ttsPronunciationOf,
  ttsVoiceFor,
  ttsVoicesOf,
  type TtsConfig,
} from '@soro/content-schema';
import {
  clipFingerprint,
  fsClipStore,
  spokenText,
  synthesizeCached,
  type ClipRender,
} from '../lib/audio-cache.ts';
import {
  frameEnvelope,
  readPcm16Mono,
  trimCarrier,
  type CarrierTrim,
} from '../lib/carrier-trim.ts';
import { costLogPath, jsonlCostLog, loadBudgetLimits } from '../lib/ai.ts';
import { loadBundle } from '../lib/bundle.ts';
import { failed, UsageError, type Command, type Context, type Outcome } from '../lib/command.ts';
import { contentRoot, isInside } from '../lib/paths.ts';
import { checkClipLength } from '../lib/clip-length.ts';
import { checkSpeakableText } from '../lib/speakable.ts';
import type { TtsProviders } from '../lib/tts.ts';
import { envTtsProviders, settingsOf, TTS_TASK } from './synthesize.ts';
import { mapAudio, slug, toneFor } from './tts-smoke.ts';

export type ExperimentHooks = {
  onResponse: (body: unknown) => void;
  onErrorResponse: (status: number, body: string) => void;
};

export type TtsExperimentDeps = {
  providers: (ctx: Context, hooks: ExperimentHooks) => TtsProviders;
  now: () => Date;
};

type VariantSpec = { key: string; description: string; pronunciation: unknown };

/** The variants file's shape; each pronunciation block is checked by the tts.json schema. */
function variantsOf(raw: unknown): VariantSpec[] | string {
  const list = (raw as { variants?: unknown } | null)?.variants;
  if (!Array.isArray(list) || !list.length) return 'expected { "variants": [ … ] }';
  for (const v of list as Record<string, unknown>[]) {
    if (typeof v?.key !== 'string' || !/^[A-Za-z0-9-]+$/.test(v.key)) return 'a variant key';
    if (typeof v.description !== 'string' || !v.description) return `${v.key}: description`;
    if (typeof v.pronunciation !== 'object' || v.pronunciation === null) {
      return `${v.key}: pronunciation`;
    }
  }
  if (new Set(list.map((v: VariantSpec) => v.key)).size !== list.length) return 'duplicate keys';
  return list as VariantSpec[];
}

type ClipResult = {
  voice: string;
  variant: string;
  item: string;
  kind: 'word' | 'sentence';
  spoken: string;
  settings: Record<string, string | number | boolean | null>;
  file?: string;
  fullFile?: string;
  trim?: CarrierTrim;
  reason?: string;
  /** CLIP_TOO_LONG: much longer than its text (`clip-length.ts`). */
  flag?: string;
  maxSeconds?: number;
  seconds: number;
  reused: boolean;
  costUsd: number;
};

const iso = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');
const secondsOf = (wav: Uint8Array) => {
  const pcm = readPcm16Mono(wav);
  return pcm ? Math.round((pcm.samples.length / pcm.rate) * 1000) / 1000 : 0;
};

export function ttsExperimentCommand(deps: TtsExperimentDeps): Command {
  return {
    name: 'tts experiment',
    summary:
      'Listening experiment: words as trimmed carrier clips and sentences whole, per voice and pronunciation variant.',
    usage:
      'soro tts experiment --language <code> --variants <file> --out <dir> [--words <w,…>] [--sentences-file <file>] [--max-usd <n>] [--record-fixtures <dir>] [--env dev|prod] [--cache <dir>] [--content <dir>]',
    options: {
      language: { type: 'string' },
      variants: { type: 'string' },
      out: { type: 'string' },
      words: { type: 'string' },
      'sentences-file': { type: 'string' },
      'max-usd': { type: 'string' },
      'record-fixtures': { type: 'string' },
      env: { type: 'string' },
      cache: { type: 'string' },
      content: { type: 'string' },
    },
    async run(values, ctx): Promise<Outcome> {
      if (typeof values.language !== 'string') throw new UsageError('--language is required');
      if (typeof values.variants !== 'string') throw new UsageError('--variants is required');
      if (typeof values.out !== 'string') throw new UsageError('--out is required');
      const env = (values.env as string | undefined) ?? 'dev';
      if (env !== 'dev' && env !== 'prod') throw new UsageError('--env must be dev or prod');
      const maxUsd = Number((values['max-usd'] as string | undefined) ?? '0.25');
      if (!(maxUsd > 0)) throw new UsageError('--max-usd must be a positive number');
      // Kept exactly as written (no NFC here): the text gate refuses a form that is not NFC.
      const words = ((values.words as string | undefined) ?? '')
        .split(',')
        .map((w) => w.trim())
        .filter(Boolean);
      const sentences =
        typeof values['sentences-file'] === 'string'
          ? readFileSync(path.resolve(values['sentences-file']), 'utf8')
              .split('\n')
              .map((l) => l.trim())
              .filter(Boolean)
          : [];
      if (!words.length && !sentences.length) {
        throw new UsageError('give --words, --sentences-file or both');
      }

      // Provider audio is private: never inside this public repository.
      const out = path.resolve(values.out);
      if (isInside(out, path.resolve(ctx.repoRoot))) {
        return failed('PUBLIC_REPOSITORY', `${out} is inside this public repository`);
      }
      const bundle = loadBundle(contentRoot(values, ctx), values.language);
      if (!bundle.ok) return failed('BUNDLE_INVALID', values.language);
      const base = bundle.value.tts;
      if (base.provider === TTS_NO_PROVIDER) {
        return failed('NO_TTS_PROVIDER', `${values.language} has tts.json provider "none"`);
      }

      // The text gate (T300), on every item before any call.
      for (const text of [...words, ...sentences]) {
        const gate = checkSpeakableText({
          text,
          ...(bundle.value.profile ? { profile: bundle.value.profile } : {}),
        });
        if (!gate.ok) return failed(gate.code, `${text}: ${gate.reason}`);
      }

      const specs = variantsOf(JSON.parse(readFileSync(path.resolve(values.variants), 'utf8')));
      if (typeof specs === 'string') return failed('VARIANT_INVALID', specs);
      const variants: { key: string; description: string; tts: TtsConfig }[] = [];
      for (const v of specs) {
        const t = ttsConfigSchema.safeParse({ ...base, pronunciation: v.pronunciation });
        if (!t.success) return failed('VARIANT_INVALID', `${v.key}: ${t.error.issues[0]?.message}`);
        variants.push({ key: v.key, description: v.description, tts: t.data });
      }

      const responses: unknown[] = [];
      const errors: { status: number; body: string }[] = [];
      const providers = deps.providers(ctx, {
        onResponse: (b) => responses.push(b),
        onErrorResponse: (status, body) => errors.push({ status, body }),
      });
      const adapter = Object.hasOwn(providers, base.provider)
        ? providers[base.provider]
        : undefined;
      if (!adapter) {
        return failed(
          'PROVIDER_NOT_REGISTERED',
          `no ${base.provider} adapter: a live run needs AI_LIVE=1 and GEMINI_API_KEY`,
        );
      }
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
      const fixturesDir =
        typeof values['record-fixtures'] === 'string'
          ? path.resolve(values['record-fixtures'])
          : undefined;
      const writeFixture = (rel: string, data: unknown) => {
        const file = path.join(fixturesDir!, rel);
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
      };
      let recordedLesson = false;
      mkdirSync(path.join(out, 'full'), { recursive: true });
      const responsesFile = path.join(out, 'responses.jsonl');

      const clips: ClipResult[] = [];
      const rejectedVariants: { variant: string; detail: string }[] = [];
      let spent = 0;
      const done = (ok: boolean, extra: Outcome['errors'] = []): Outcome => {
        const totalCostUsd = Math.round(spent * 1e9) / 1e9;
        const data = {
          out,
          calls: clips.filter((c) => !c.reused).length,
          totalCostUsd,
          rejectedVariants,
          clips: clips.length,
          flagged: clips.filter((c) => c.flag).length,
        };
        writeFileSync(
          path.join(out, 'results.json'),
          JSON.stringify(
            {
              createdAt: iso(now),
              language: values.language,
              variants: variants.map((v) => ({
                key: v.key,
                description: v.description,
                pronunciation: (v.tts as { pronunciation?: unknown }).pronunciation,
              })),
              ...data,
              clips,
            },
            null,
            2,
          ) + '\n',
        );
        return { ok, data, errors: extra, warnings: [] };
      };

      const items = [
        ...words.map((text) => ({ text, kind: 'word' as const })),
        ...sentences.map((text) => ({ text, kind: 'sentence' as const })),
      ];
      for (const variant of variants) {
        const p = ttsPronunciationOf(variant.tts)!;
        for (const voiceEntry of ttsVoicesOf(variant.tts)) {
          if (rejectedVariants.some((r) => r.variant === variant.key)) break;
          const voice = ttsVoiceFor(variant.tts, voiceEntry.key)!;
          for (const item of items) {
            const render: ClipRender = {
              ...(item.kind === 'word' && p.carrierPhrase
                ? { carrierPhrase: p.carrierPhrase }
                : {}),
              ...(p.lessonStyle ? { lessonStyle: p.lessonStyle } : {}),
            };
            const spoken = spokenText(item.text, render);
            const fingerprint = clipFingerprint({
              tts: variant.tts,
              voiceKey: voiceEntry.key,
              text: item.text,
              speechInput: { kind: 'text' },
              render,
            });
            if (!store.get(fingerprint)) {
              const estimate =
                adapter.estimateCostUsd?.({
                  text: spoken,
                  voice,
                  ...(render.lessonStyle ? { lessonStyle: render.lessonStyle } : {}),
                }) ?? 0;
              if (spent + estimate > maxUsd) {
                return done(false, [
                  {
                    code: 'MAX_COST_REACHED',
                    message: `stopped before ${voiceEntry.key} ${variant.key} "${item.text}": $${spent.toFixed(6)} spent, the next call is estimated at $${estimate.toFixed(6)}, the limit is $${maxUsd}`,
                  },
                ]);
              }
              const allowed = await budget.check(TTS_TASK, estimate);
              if (!allowed.ok) return done(false, [{ code: 'BUDGET_EXCEEDED', message: TTS_TASK }]);
            }
            const before = responses.length;
            const errorsBefore = errors.length;
            const r = await synthesizeCached({
              tts: variant.tts,
              voiceKey: voiceEntry.key,
              providers,
              store,
              text: item.text,
              speechInput: { kind: 'text' },
              render,
            });
            if (!r.ok) {
              // A speech language code the provider refuses: skip the variant, and say so.
              if (voice.speechLanguageCode && /^HTTP 400\b/.test(r.detail ?? '')) {
                rejectedVariants.push({ variant: variant.key, detail: r.detail! });
                const refused = errors.slice(errorsBefore).find((e) => e.status === 400);
                if (fixturesDir && refused) {
                  let body: unknown = refused.body;
                  try {
                    body = JSON.parse(refused.body);
                  } catch {
                    // kept as text
                  }
                  writeFixture('google-tts/error-400-language-code.json', body);
                }
                break;
              }
              return done(false, [
                {
                  code: r.error,
                  message: `${voiceEntry.key} ${variant.key} "${item.text}"${r.detail ? `: ${r.detail}` : ''}`,
                },
              ]);
            }
            if (!r.reused) {
              spent += r.clip.provenance.costUsd;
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
              appendFileSync(
                responsesFile,
                JSON.stringify({
                  voice: voiceEntry.key,
                  variant: variant.key,
                  text: spoken,
                  lessonStyle: render.lessonStyle ?? null,
                  response: mapAudio(body, (d) => `<${d.length} base64 characters omitted>`),
                }) + '\n',
              );
              if (fixturesDir && !recordedLesson && render.lessonStyle) {
                writeFixture('google-tts/response-lesson-recorded.json', {
                  $comment: `Recorded from a real ${base.provider} response on ${iso(now)} (soro tts experiment, variant ${variant.key}: "${spoken}" with the lesson style "${render.lessonStyle}", voice ${voiceEntry.key}). The audio is replaced by a 0.4 s tone in the same format: provider audio never goes in this public repository.`,
                  ...(mapAudio(body, (_d, mimeType) => toneFor(mimeType)) as object),
                });
                recordedLesson = true;
              }
            }

            const name = `${voiceEntry.key}_${variant.key}_${slug(item.text)}.wav`;
            const result: ClipResult = {
              voice: voiceEntry.key,
              variant: variant.key,
              item: item.text,
              kind: item.kind,
              spoken,
              settings: settingsOf(voice, render),
              seconds: secondsOf(r.clip.audio),
              reused: r.reused,
              costUsd: r.reused ? 0 : r.clip.provenance.costUsd,
            };
            const length = checkClipLength(r.clip.audio, spoken);
            result.maxSeconds = length.maxSeconds;
            if (!length.ok) result.flag = length.reason;
            if (render.carrierPhrase) {
              result.fullFile = `full/${name}`;
              writeFileSync(path.join(out, result.fullFile), r.clip.audio);
              const cut = trimCarrier(r.clip.audio);
              if (cut.ok) {
                result.file = name;
                result.trim = cut.trim;
                writeFileSync(path.join(out, name), cut.audio);
              } else {
                result.reason = cut.reason;
              }
              if (fixturesDir && variant === variants[0]) {
                writeFixture(`carrier-trim/${name.replace(/\.wav$/, '.json')}`, {
                  $comment: `10 ms RMS frames of a real carrier clip (soro tts experiment, ${iso(now)}: "${spoken}", voice ${voiceEntry.key}, variant ${variant.key}), energy only, with the cut found then.`,
                  ...frameEnvelope(r.clip.audio),
                  expected: cut.ok ? cut.trim : { reason: cut.reason },
                });
              }
            } else {
              result.file = name;
              writeFileSync(path.join(out, name), r.clip.audio);
            }
            clips.push(result);
          }
        }
      }
      return done(true);
    },
  };
}

export const defaultTtsExperimentDeps = (): TtsExperimentDeps => ({
  providers: (ctx, hooks) => envTtsProviders(ctx, (u, i) => fetch(u, i), hooks),
  now: () => new Date(),
});
