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
// The budget guard is checked before every provider call, and every call is logged. Until the
// live adapters exist (T245, T246) no provider is registered here, so nothing is ever called
// live; `SORO_AI_FIXTURES` registers recorded-fixture providers for dry runs.
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createBudgetGuard, createFixtureTts, TTS_PROVIDERS } from '@soro/ai';
import {
  contentItemSchema,
  TTS_NO_PROVIDER,
  ttsVoiceOf,
  type ContentItem,
} from '@soro/content-schema';
import { clipFingerprint, fsClipStore, synthesizeCached } from '../lib/audio-cache.ts';
import { costLogPath, jsonlCostLog, loadBudgetLimits } from '../lib/ai.ts';
import { post, type FetchFn } from '../lib/backend.ts';
import { loadBundle } from '../lib/bundle.ts';
import { failed, UsageError, type Command, type Context, type Outcome } from '../lib/command.ts';
import type { Issue } from '../lib/issues.ts';
import { contentRoot, coursesRoot, draftsRoot, findCourseDir } from '../lib/paths.ts';
import type { TtsProviders } from '../lib/tts.ts';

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

/** Every primitive setting the provider was given, for provenance (`settings`). */
function settingsOf(voice: NonNullable<ReturnType<typeof ttsVoiceOf>>) {
  const out: Record<string, string | number | boolean | null> = {
    styleInstruction: voice.styleInstruction,
    speakingRate: voice.speakingRate,
    pitch: voice.pitch,
    sampleRateHz: voice.sampleRateHz,
  };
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
      const latest = new Map<string, ContentItem>();
      for (const i of items) {
        const prev = latest.get(i.itemId);
        if (!prev || i.version > prev.version) latest.set(i.itemId, i);
      }

      const bundle = loadBundle(root, course.targetLanguage, { requireProfile: true });
      if (!bundle.ok) return failed('BUNDLE_INVALID', course.targetLanguage);
      const tts = bundle.value.tts;
      const voice = ttsVoiceOf(tts);
      if (!voice || tts.provider === TTS_NO_PROVIDER) {
        return failed('NO_TTS_PROVIDER', `${course.targetLanguage} has tts.json provider "none"`);
      }
      if (input === 'phonemes') {
        // FR-084: needs a voice that takes phonemes and the bundle's g2p adapter (T243).
        return voice.phoneticInput.formats.length === 0
          ? failed(
              'PHONEMES_NOT_SUPPORTED',
              `${voice.provider}/${voice.voiceName} takes no phoneme format`,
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
        else sources.push(item);
      }
      if (errors.length) return { ok: false, errors, warnings: [] };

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
      let generated = 0;
      let reused = 0;
      for (const source of sources) {
        const fingerprint = clipFingerprint({ tts, text: source.text!, speechInput });
        const current = source.audioItemId ? latest.get(source.audioItemId) : undefined;
        const currentFp =
          current?.provenance.origin === 'aiSynthesized'
            ? current.provenance.fingerprint
            : undefined;
        if (currentFp === fingerprint) {
          unchanged.push(source.itemId);
          continue;
        }
        if (!store.get(fingerprint)) {
          // Checked before every provider call; fails closed (contracts/ai-interface.md "Cost").
          // A real estimate per adapter comes with T245; fixtures cost nothing.
          const allowed = await budget.check(TTS_TASK, 0);
          if (!allowed.ok) return failed('BUDGET_EXCEEDED', `${TTS_TASK}: ${source.itemId}`);
        }
        const r = await synthesizeCached({
          tts,
          providers,
          store,
          text: source.text!,
          speechInput,
        });
        if (!r.ok) {
          const hint =
            r.error === 'PROVIDER_NOT_REGISTERED'
              ? `no ${tts.provider} adapter is registered (T245/T246); no live call is made before the maintainer approves the cost`
              : source.itemId;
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

        const itemId = source.audioItemId ?? `${source.itemId}.audio`;
        const version =
          Math.max(0, ...items.filter((i) => i.itemId === itemId).map((i) => i.version)) + 1;
        const ext = clip.mimeType.slice('audio/'.length);
        const mediaPath = `media/${itemId}.v${version}.${ext}`;
        mkdirSync(path.join(outDir, 'media'), { recursive: true });
        writeFileSync(path.join(outDir, mediaPath), clip.audio);
        const item = {
          itemId,
          version,
          languageCode: source.languageCode,
          kind: 'audio',
          text: source.text,
          mediaPath,
          sha256: createHash('sha256').update(clip.audio).digest('hex'),
          bytes: clip.audio.length,
          provenance: {
            origin: 'aiSynthesized',
            provider: voice.provider,
            model: voice.model,
            voiceId: voice.voiceName,
            voiceName: voice.voiceName,
            voiceLocale: voice.voiceLocale,
            settings: settingsOf(voice),
            speechInput,
            sourceItemId: source.itemId,
            sourceItemVersion: source.version,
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

      const data = { runId, drafted: drafted.length, generated, reused, unchanged };
      if (!drafted.length) return { ok: true, data, errors: [], warnings: [] };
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
        return { ok: true, data: { ...data, file, submitted: 0 }, errors: [], warnings: [] };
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
          warnings: [{ code: 'DRAFT_WRITTEN', path: file, message: 'submit again with the file' }],
        };
      }
      return { ok: true, data: { ...data, file, submitted: r.data }, errors: [], warnings: [] };
    },
  };
}

/** Providers from the environment: none, unless `SORO_AI_FIXTURES` asks for a dry run, which
 * registers a recorded-fixture provider under every adapter name (no network). */
export function envTtsProviders(ctx: Context): TtsProviders {
  if (!ctx.env.SORO_AI_FIXTURES) return {};
  return Object.fromEntries(TTS_PROVIDERS.map((name) => [name, createFixtureTts(name)]));
}

const defaultRunId = (now: Date) =>
  `${iso(now)
    .replace(/[-:TZ]/g, '')
    .slice(0, 14)}-${randomBytes(3).toString('hex')}`;

export const defaultSynthesizeDeps = (): SynthesizeDeps => ({
  fetchFn: (u, i) => fetch(u, i),
  providers: envTtsProviders,
  now: () => new Date(),
  newRunId: defaultRunId,
});
