// `soro content synthesize` (T233; contracts/tools-cli.md; FR-010, FR-012, FR-082, FR-084).
//
//   soro content synthesize --course <id> --items <id,…> [--input text|phonemes] [--local-only]
//
// For each approved target-language text item, generates a clip with the language's `tts.json`
// through the generation cache (T247): a provider is called only for a new fingerprint. Each clip
// becomes a drafted `audio` item with `aiSynthesized` provenance (fingerprint included), written
// with its master to the drafts directory and queued for review with `content_submit_drafts`.
// Clips go through the same validation, review and approval as text; there is no command for
// recording audio. A rejected clip is regenerated, with adjusted text, settings or voice, as the
// next version of the same audio item.
//
// Each item is spoken by one voice character, assigned from its item ID and kept for every later
// version of its clip (FR-106, `voices.ts`), so there is one clip per item whatever the number of
// voices.
//
// Pronunciation (T300; tts.json `pronunciation`): before any call, each text must pass the text
// gate (`speakable.ts`: the approved, NFC form with only the profile's marks). A learning-item form
// is spoken inside the carrier phrase and trimmed at the pause (`carrier-trim.ts`), the cut in
// provenance; a form with no clear pause is not drafted but reported for review
// (`needsReview`). Sentences are spoken whole. The lesson style goes with every clip here (all are
// target-language lesson clips). `takes` > 1 drafts each take as a version of the audio item, for
// the reviewer to approve the best (`soro review decide --version`).
//
// The budget guard is checked before every provider call with the adapter's cost estimate, and
// every call is logged. The live Google adapter (T245) is registered only with AI_LIVE=1 and
// GEMINI_API_KEY set; `SORO_AI_FIXTURES` registers recorded-fixture providers for dry runs instead.
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  createBudgetGuard,
  createFixtureTts,
  createGoogleTts,
  TTS_PROVIDERS,
  type FetchLike,
  type TtsVoiceConfig,
} from '@soro/ai';
import {
  contentItemSchema,
  TTS_NO_PROVIDER,
  ttsPronunciationOf,
  ttsVoiceFor,
  type ContentItem,
  type TtsVoiceSettings,
} from '@soro/content-schema';
import {
  clipFingerprint,
  fsClipStore,
  spokenText,
  synthesizeCached,
  type ClipRender,
} from '../lib/audio-cache.ts';
import { trimCarrier } from '../lib/carrier-trim.ts';
import { checkClipLength } from '../lib/clip-length.ts';
import { checkSpeakableText } from '../lib/speakable.ts';
import { costLogPath, jsonlCostLog, loadBudgetLimits, loadTtsPricing } from '../lib/ai.ts';
import { post, type FetchFn } from '../lib/backend.ts';
import { loadBundle } from '../lib/bundle.ts';
import { failed, UsageError, type Command, type Context, type Outcome } from '../lib/command.ts';
import type { Issue } from '../lib/issues.ts';
import { contentRoot, coursesRoot, draftsRoot, findCourseDir } from '../lib/paths.ts';
import type { TtsProviders } from '../lib/tts.ts';
import { assignVoice } from '../lib/voices.ts';

export const TTS_TASK = 'tts.synthesize';

export type SynthesizeDeps = {
  fetchFn: FetchFn;
  /** Text-to-speech adapters by registered name (live ones arrive with T245 and T246). */
  providers: (ctx: Context) => TtsProviders;
  now: () => Date;
  newRunId: (now: Date) => string;
};

/** One synthesis run, written to `<drafts>/<courseId>/<runId>.json` beside `media/`. */
export type SynthesisRun = {
  runId: string;
  courseId: string;
  task: typeof TTS_TASK;
  createdAt: string;
  items: ContentItem[];
};

const iso = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');
const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));
type Json = Record<string, unknown>;

/** A sentence with a blank (`___`) is shown, not spoken (FR-082). */
const isSpoken = (text: string) => !text.includes('___');

/** The clip store: `--cache <dir>`, else `SORO_AUDIO_CACHE`, else `~/.soro/audio-cache`. Masters
 * are provider output, so they stay on this machine (and later private Storage, T248). */
const clipCacheDir = (values: Record<string, unknown>, ctx: Context) =>
  path.resolve(
    typeof values.cache === 'string'
      ? values.cache
      : (ctx.env.SORO_AUDIO_CACHE ?? path.join(ctx.homeDir, '.soro', 'audio-cache')),
  );

/** Every primitive setting the provider was given, and how the clip was rendered, for
 * provenance (`settings`). */
export function settingsOf(voice: TtsVoiceConfig, render: ClipRender = {}) {
  const out: Record<string, string | number | boolean | null> = {
    style: voice.style,
    sampleRateHz: voice.sampleRateHz,
  };
  if (voice.speakingRate !== undefined) out.speakingRate = voice.speakingRate;
  if (voice.pitch !== undefined) out.pitch = voice.pitch;
  if (voice.temperature !== undefined) out.temperature = voice.temperature;
  if (voice.speechLanguageCode !== undefined) out.speechLanguageCode = voice.speechLanguageCode;
  if (render.carrierPhrase) out.carrierPhrase = render.carrierPhrase;
  if (render.lessonStyle) out.lessonStyle = render.lessonStyle;
  for (const [k, v] of Object.entries(voice.providerSettings ?? {})) {
    if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) {
      out[`providerSettings.${k}`] = v as string | number | boolean | null;
    }
  }
  return out;
}

export function synthesizeCommand(deps: SynthesizeDeps): Command {
  return {
    name: 'content synthesize',
    summary:
      'Generate audio clips for approved text items with the language’s tts.json, through the generation cache, and queue them for review.',
    usage:
      'soro content synthesize --course <id> --items <id,…> [--input text|phonemes] [--env dev|prod] [--local-only] [--cache <dir>] [--content <dir>] [--courses <dir>] [--drafts <dir>]',
    options: {
      course: { type: 'string' },
      items: { type: 'string' },
      input: { type: 'string' },
      env: { type: 'string' },
      'local-only': { type: 'boolean' },
      cache: { type: 'string' },
      content: { type: 'string' },
      courses: { type: 'string' },
      drafts: { type: 'string' },
    },
    async run(values, ctx): Promise<Outcome> {
      if (typeof values.course !== 'string') throw new UsageError('--course is required');
      if (typeof values.items !== 'string' || !values.items.trim()) {
        throw new UsageError('--items is required');
      }
      const input = (values.input as string | undefined) ?? 'text';
      if (input !== 'text' && input !== 'phonemes') {
        throw new UsageError('--input must be text or phonemes');
      }
      const env = (values.env as string | undefined) ?? 'dev';
      if (env !== 'dev' && env !== 'prod') throw new UsageError('--env must be dev or prod');
      const ids = [
        ...new Set(
          values.items
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        ),
      ];

      // Drafts are private (T290): resolved, and refused inside this repository, before any call.
      const drafts = draftsRoot(values, ctx);
      if (!drafts.ok) return failed(drafts.code, drafts.message);
      const root = contentRoot(values, ctx);
      const courseDir = findCourseDir(root, values.course, coursesRoot(values, ctx));
      if (!courseDir) return failed('COURSE_NOT_FOUND', values.course);
      const course = readJson(path.join(courseDir, 'course.json')) as {
        courseId: string;
        targetLanguage: string;
      };
      const items = readJson(path.join(courseDir, 'items.json')) as ContentItem[];
      // Learning-item forms are spoken in the carrier phrase; sentences are spoken whole (T300).
      const readList = (f: string) =>
        existsSync(path.join(courseDir, f)) ? (readJson(path.join(courseDir, f)) as Json[]) : [];
      const sentenceIds = new Set(readList('sentences.json').map((x) => x.targetItemId as string));
      const formIds = new Set(
        readList('learning-items.json').flatMap((x) => (x.formItemIds as string[]) ?? []),
      );
      const latest = new Map<string, ContentItem>();
      for (const i of items) {
        const prev = latest.get(i.itemId);
        if (!prev || i.version > prev.version) latest.set(i.itemId, i);
      }

      const bundle = loadBundle(root, course.targetLanguage, { requireProfile: true });
      if (!bundle.ok) return failed('BUNDLE_INVALID', course.targetLanguage);
      const tts = bundle.value.tts;
      if (tts.provider === TTS_NO_PROVIDER) {
        return failed('NO_TTS_PROVIDER', `${course.targetLanguage} has tts.json provider "none"`);
      }
      const settings = tts as TtsVoiceSettings;
      if (input === 'phonemes') {
        // FR-084: needs voices that take phonemes and the bundle's g2p adapter (T243).
        return settings.phoneticInput.formats.length === 0
          ? failed(
              'PHONEMES_NOT_SUPPORTED',
              `${settings.provider}/${settings.model} takes no phoneme format`,
            )
          : failed('G2P_NOT_AVAILABLE', 'phoneme input arrives with T243');
      }

      // Every requested item must be an approved, spoken, target-language text item.
      const errors: Issue[] = [];
      const sources: ContentItem[] = [];
      for (const itemId of ids) {
        const item = latest.get(itemId);
        if (!item) errors.push({ code: 'ITEM_NOT_FOUND', itemId });
        else if (item.kind !== 'text' || item.languageCode !== course.targetLanguage) {
          errors.push({
            code: 'NOT_TARGET_TEXT',
            itemId,
            message: `${item.kind} ${item.languageCode}`,
          });
        } else if (item.withdrawn) errors.push({ code: 'ITEM_WITHDRAWN', itemId });
        else if (item.approval.status !== 'approved') {
          errors.push({ code: 'ITEM_NOT_APPROVED', itemId, message: item.approval.status });
        } else if (!isSpoken(item.text!)) errors.push({ code: 'NOT_SPOKEN', itemId });
        else {
          // The text gate (T300): the approved, NFC form with only the profile's marks.
          const gate = checkSpeakableText({
            text: item.text!,
            approvedText: item.text!,
            ...(bundle.value.profile ? { profile: bundle.value.profile } : {}),
          });
          if (!gate.ok) errors.push({ code: gate.code, itemId, message: gate.reason });
          else sources.push(item);
        }
      }
      if (errors.length) return { ok: false, errors, warnings: [] };
      const pronunciation = ttsPronunciationOf(tts)!;

      const now = deps.now();
      const log = jsonlCostLog(costLogPath(ctx));
      const budget = createBudgetGuard({ limits: loadBudgetLimits(ctx), log, env, now: deps.now });
      const store = fsClipStore(clipCacheDir(values, ctx));
      const providers = deps.providers(ctx);
      const speechInput = { kind: 'text' as const };
      const runId = deps.newRunId(now);
      const outDir = path.join(drafts.dir, course.courseId);

      const drafted: ContentItem[] = [];
      const unchanged: string[] = [];
      const needsReview: {
        itemId: string;
        reason: string;
        seconds?: number;
        maxSeconds?: number;
      }[] = [];
      const warnings: Issue[] = [];
      let generated = 0;
      let reused = 0;
      for (const source of sources) {
        const current = source.audioItemId ? latest.get(source.audioItemId) : undefined;
        const currentProvenance =
          current?.provenance.origin === 'aiSynthesized' ? current.provenance : undefined;
        // FR-106: the item's voice, kept from its current clip while that voice is listed.
        const assigned = assignVoice(tts, source.itemId, currentProvenance?.voiceKey)!;
        const voice = ttsVoiceFor(tts, assigned.key)!;
        const isForm = formIds.has(source.itemId) && !sentenceIds.has(source.itemId);
        const carrierPhrase = isForm ? pronunciation.carrierPhrase : undefined;
        const takes = pronunciation.takes;
        const renders: ClipRender[] = Array.from({ length: takes }, (_, i) => ({
          ...(carrierPhrase ? { carrierPhrase } : {}),
          ...(pronunciation.lessonStyle ? { lessonStyle: pronunciation.lessonStyle } : {}),
          ...(takes > 1 ? { take: { index: i + 1, of: takes } } : {}),
        }));
        const fingerprints = renders.map((render) =>
          clipFingerprint({ tts, voiceKey: assigned.key, text: source.text!, speechInput, render }),
        );
        if (currentProvenance && fingerprints.includes(currentProvenance.fingerprint)) {
          unchanged.push(source.itemId);
          continue;
        }
        const itemId = source.audioItemId ?? `${source.itemId}.audio`;
        let version = Math.max(
          0,
          ...items.filter((i) => i.itemId === itemId).map((i) => i.version),
        );
        for (const [t, render] of renders.entries()) {
          if (!store.get(fingerprints[t]!)) {
            // Checked before every provider call with the adapter's upper-bound estimate; fails
            // closed (contracts/ai-interface.md "Cost"). Recorded fixtures have none and cost
            // nothing.
            const adapter = Object.hasOwn(providers, tts.provider)
              ? providers[tts.provider]
              : undefined;
            const estimate =
              adapter?.estimateCostUsd?.({
                text: spokenText(source.text!, render),
                voice,
                ...(render.lessonStyle ? { lessonStyle: render.lessonStyle } : {}),
              }) ?? 0;
            const allowed = await budget.check(TTS_TASK, estimate);
            if (!allowed.ok) return failed('BUDGET_EXCEEDED', `${TTS_TASK}: ${source.itemId}`);
          }
          const r = await synthesizeCached({
            tts,
            voiceKey: assigned.key,
            providers,
            store,
            text: source.text!,
            speechInput,
            render,
          });
          if (!r.ok) {
            const hint =
              r.error === 'PROVIDER_NOT_REGISTERED'
                ? `no ${tts.provider} adapter is registered (T245/T246); no live call is made before the maintainer approves the cost`
                : `${source.itemId}${r.detail ? `: ${r.detail}` : ''}`;
            return failed(r.error, hint);
          }
          const clip = r.clip;
          if (r.reused) reused++;
          else {
            generated++;
            await budget.record({
              requestId: clip.provenance.requestId,
              task: TTS_TASK,
              provider: clip.provenance.provider,
              model: clip.provenance.model,
              costUsd: clip.provenance.costUsd,
              latencyMs: clip.provenance.latencyMs,
              env,
              at: iso(now),
              actor: 'tools',
              clipFingerprint: clip.fingerprint,
              characters: clip.characters,
            });
          }

          // A clip much longer than what it was asked to say is drafted but flagged for review:
          // the model may have said something else (T301: inline style text was read aloud).
          const length = checkClipLength(clip.audio, spokenText(source.text!, render));
          if (!length.ok) {
            const { ok: _ok, ...flag } = length;
            needsReview.push({ itemId: source.itemId, ...flag });
            warnings.push({
              code: length.reason,
              itemId: source.itemId,
              message: `${length.seconds} s, over the ${length.maxSeconds} s expected: listen for extra speech`,
            });
          }

          // A form in the carrier phrase is trimmed at the pause; with no clear pause it fails
          // safely: nothing is drafted, and it is reported for review. A new take is the fix
          // (the reviewer picks the best).
          let audio = clip.audio;
          let trim;
          if (render.carrierPhrase) {
            const cut = trimCarrier(clip.audio);
            if (!cut.ok) {
              needsReview.push({ itemId: source.itemId, reason: cut.reason });
              warnings.push({
                code: cut.reason,
                itemId: source.itemId,
                message: 'not trimmed and not drafted: listen to the take and regenerate',
              });
              continue;
            }
            audio = cut.audio;
            trim = cut.trim;
          }

          version++;
          const ext = clip.mimeType.slice('audio/'.length);
          const mediaPath = `media/${itemId}.v${version}.${ext}`;
          mkdirSync(path.join(outDir, 'media'), { recursive: true });
          writeFileSync(path.join(outDir, mediaPath), audio);
          const item = {
            itemId,
            version,
            languageCode: source.languageCode,
            kind: 'audio',
            text: source.text,
            mediaPath,
            sha256: createHash('sha256').update(audio).digest('hex'),
            bytes: audio.length,
            provenance: {
              origin: 'aiSynthesized',
              provider: voice.provider,
              model: voice.model,
              voiceId: voice.voiceId,
              voiceName: assigned.character,
              voiceKey: assigned.key,
              settings: settingsOf(voice, render),
              speechInput,
              sourceItemId: source.itemId,
              sourceItemVersion: source.version,
              ...(trim ? { trim } : {}),
              ...(render.take ? { take: render.take } : {}),
              fingerprint: clip.fingerprint,
              createdAt: iso(now),
            },
            approval: { status: 'drafted', baseline: source.approval.baseline },
            withdrawn: false,
          };
          const v = contentItemSchema.safeParse(item);
          if (!v.success) {
            return failed('SCHEMA_INVALID', `${itemId}: ${v.error.issues[0]?.message}`);
          }
          drafted.push(v.data);
        }
      }

      const data = { runId, drafted: drafted.length, generated, reused, unchanged, needsReview };
      if (!drafted.length) return { ok: true, data, errors: [], warnings };
      const run: SynthesisRun = {
        runId,
        courseId: course.courseId,
        task: TTS_TASK,
        createdAt: iso(now),
        items: drafted,
      };
      mkdirSync(outDir, { recursive: true });
      const file = path.join(outDir, `${runId}.json`);
      writeFileSync(file, JSON.stringify(run, null, 2) + '\n');

      if (values['local-only']) {
        return { ok: true, data: { ...data, file, submitted: 0 }, errors: [], warnings };
      }
      const r = await post(deps.fetchFn, ctx, '/rest/v1/rpc/content_submit_drafts', {
        items: drafted.map((i) => ({
          itemId: i.itemId,
          version: i.version,
          languageCode: i.languageCode,
          kind: i.kind,
          contentType: i.contentType ?? i.kind,
          text: i.text,
          mediaPath: i.mediaPath,
          provenance: i.provenance,
          baseline: i.approval.baseline,
        })),
      });
      if (!r.ok) {
        return {
          ...r.outcome,
          data: { ...data, file, submitted: 0 },
          warnings: [
            ...warnings,
            { code: 'DRAFT_WRITTEN', path: file, message: 'submit again with the file' },
          ],
        };
      }
      return { ok: true, data: { ...data, file, submitted: r.data }, errors: [], warnings };
    },
  };
}

/** Providers from the environment. `SORO_AI_FIXTURES` registers a recorded-fixture provider under
 * every adapter name (no network). Otherwise the live Google adapter (T245) is registered only when
 * AI_LIVE=1 and GEMINI_API_KEY are both set: a paid call needs both, on purpose. ElevenLabs (T246)
 * is never registered live (not subscribed). */
export function envTtsProviders(
  ctx: Context,
  fetchFn: FetchLike = (u, i) => fetch(u, i),
  hooks: {
    onResponse?: (body: unknown) => void;
    onErrorResponse?: (status: number, body: string) => void;
  } = {},
): TtsProviders {
  if (ctx.env.SORO_AI_FIXTURES) {
    return Object.fromEntries(TTS_PROVIDERS.map((name) => [name, createFixtureTts(name)]));
  }
  if (ctx.env.AI_LIVE !== '1' || !ctx.env.GEMINI_API_KEY) return {};
  return {
    google: createGoogleTts({
      env: ctx.env,
      fetchFn,
      pricing: loadTtsPricing(ctx).google,
      ...hooks,
    }),
  };
}

const defaultRunId = (now: Date) =>
  `${iso(now)
    .replace(/[-:TZ]/g, '')
    .slice(0, 14)}-${randomBytes(3).toString('hex')}`;

export const defaultSynthesizeDeps = (): SynthesizeDeps => ({
  fetchFn: (u, i) => fetch(u, i),
  providers: (ctx) => envTtsProviders(ctx),
  now: () => new Date(),
  newRunId: defaultRunId,
});
