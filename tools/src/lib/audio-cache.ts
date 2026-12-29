// The audio generation cache (T247; research "Audio lifecycle and cost"; FR-082, FR-084).
//
// A clip's **fingerprint** is the SHA-256 of a canonical JSON of the displayed text (NFC, with
// whitespace collapsed), the speech input, the language, and what the provider is given: the
// provider, model, the item's assigned voice (voice ID and style; FR-106) and every shared setting.
// Adding a voice, or editing a character's name, role or design reference, changes no clip. `synthesizeCached` reuses any clip with
// the same fingerprint and calls a provider only for a new one, so there is one clip per
// learning-item form, reused across lessons and units. `soro pack build` never calls a provider: it
// only reads clips already in the course.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { AiCallProvenance, SpeechInput, SynthesizedAudio } from '@soro/ai';
import {
  CARRIER_WORD_SLOT,
  canonicalJson,
  TTS_NO_PROVIDER,
  ttsVoiceFor,
  type TtsConfig,
} from '@soro/content-schema';
import { synthesizeFor, type SynthesisError, type TtsProviders } from './tts.ts';

/** The displayed text as the fingerprint sees it: NFC, trimmed, inner whitespace collapsed. */
export const fingerprintText = (text: string): string =>
  text.normalize('NFC').trim().replace(/\s+/gu, ' ');

/** How a clip is rendered (T300): a form inside the language's carrier phrase, a
 * pronunciation-only lesson style for target-language lesson clips, and which take it is. */
export type ClipRender = {
  carrierPhrase?: string;
  lessonStyle?: string;
  take?: { index: number; of: number };
  /** A new take after the reviewer requested changes (spec 002 `--redo-requested`): the version
   * it will be. Its own fingerprint, so the cache never returns the requested take again; what is
   * spoken is unchanged. */
  redo?: number;
  /** Another take of a clip that could not be trimmed (no clear pause): 1, 2, … Its own fingerprint,
   * so the cache never returns the unusable take again. */
  retake?: number;
};

/** The render's set fields; undefined when none is set (a plain clip keeps its old fingerprint). */
function renderOf(r: ClipRender | undefined): ClipRender | undefined {
  if (!r) return undefined;
  const out: ClipRender = {
    ...(r.carrierPhrase ? { carrierPhrase: r.carrierPhrase } : {}),
    ...(r.lessonStyle ? { lessonStyle: r.lessonStyle } : {}),
    ...(r.take && r.take.of > 1 ? { take: r.take } : {}),
    ...(r.redo ? { redo: r.redo } : {}),
    ...(r.retake ? { retake: r.retake } : {}),
  };
  return Object.keys(out).length ? out : undefined;
}

/** What is spoken: the form inside the carrier phrase, or the text itself. */
export const spokenText = (text: string, render?: ClipRender): string => {
  const t = text.normalize('NFC');
  return render?.carrierPhrase ? render.carrierPhrase.replace(CARRIER_WORD_SLOT, t) : t;
};

/** Throws for a language with no provider or a voice key it does not list. */
export function clipFingerprint(req: {
  tts: TtsConfig;
  voiceKey: string;
  text: string;
  speechInput: SpeechInput;
  render?: ClipRender | undefined;
}): string {
  const voice = ttsVoiceFor(req.tts, req.voiceKey);
  if (!voice) throw new Error(`no voice "${req.voiceKey}" in ${req.tts.languageCode} tts.json`);
  const render = renderOf(req.render);
  const canonical = canonicalJson({
    text: fingerprintText(req.text),
    speechInput: req.speechInput,
    languageCode: req.tts.languageCode,
    voice,
    ...(render ? { render } : {}),
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

/** A generated clip: the provider's master and what made it. */
export type CachedClip = SynthesizedAudio & {
  fingerprint: string;
  provenance: AiCallProvenance;
};

export interface ClipStore {
  get(fingerprint: string): CachedClip | undefined;
  put(clip: CachedClip): void;
}

export function memoryClipStore(): ClipStore {
  const clips = new Map<string, CachedClip>();
  return {
    get: (fp) => clips.get(fp),
    put: (clip) => void clips.set(clip.fingerprint, clip),
  };
}

const FINGERPRINT = /^[0-9a-f]{64}$/;
/** `audio/wav` → `wav`, `audio/flac` → `flac`. */
const extensionOf = (mimeType: SynthesizedAudio['mimeType']) => mimeType.slice('audio/'.length);

/** Clips in a directory: `<fingerprint>.<wav|flac>` with `<fingerprint>.json` beside it. Masters
 * hold provider output, so the directory is private (never in this repository). */
export function fsClipStore(dir: string): ClipStore {
  const meta = (fp: string) => path.join(dir, `${fp}.json`);
  return {
    get(fp) {
      if (!FINGERPRINT.test(fp) || !existsSync(meta(fp))) return undefined;
      const m = JSON.parse(readFileSync(meta(fp), 'utf8')) as Omit<CachedClip, 'audio'>;
      const audio = path.join(dir, `${fp}.${extensionOf(m.mimeType)}`);
      if (!existsSync(audio)) return undefined;
      return { ...m, audio: new Uint8Array(readFileSync(audio)) };
    },
    put(clip) {
      if (!FINGERPRINT.test(clip.fingerprint)) throw new Error('bad fingerprint');
      mkdirSync(dir, { recursive: true });
      const { audio, ...m } = clip;
      const file = path.join(dir, `${clip.fingerprint}.${extensionOf(clip.mimeType)}`);
      writeFileSync(`${file}.tmp`, audio);
      renameSync(`${file}.tmp`, file);
      // The metadata is written last, so a clip is only found once its audio is complete.
      writeFileSync(`${meta(clip.fingerprint)}.tmp`, JSON.stringify(m, null, 2) + '\n');
      renameSync(`${meta(clip.fingerprint)}.tmp`, meta(clip.fingerprint));
    },
  };
}

export type CachedSynthesis =
  | { ok: true; clip: CachedClip; reused: boolean }
  | { ok: false; error: SynthesisError; detail?: string; provenance?: AiCallProvenance };

/** Returns the clip for this text, speech input and voice, generating it only if no clip with
 * the same fingerprint exists. */
export async function synthesizeCached(req: {
  tts: TtsConfig;
  /** The item's assigned voice (`assignVoice`, FR-106). */
  voiceKey: string;
  providers: TtsProviders;
  store: ClipStore;
  text: string;
  speechInput: SpeechInput;
  render?: ClipRender | undefined;
}): Promise<CachedSynthesis> {
  if (req.tts.provider === TTS_NO_PROVIDER) return { ok: false, error: 'NO_TTS_PROVIDER' };
  if (!ttsVoiceFor(req.tts, req.voiceKey)) return { ok: false, error: 'VOICE_NOT_FOUND' };
  const fingerprint = clipFingerprint(req);
  const existing = req.store.get(fingerprint);
  if (existing) return { ok: true, clip: existing, reused: true };
  const render = renderOf(req.render);
  const r = await synthesizeFor(req.tts, req.providers, {
    text: spokenText(req.text, render),
    speechInput: req.speechInput,
    voiceKey: req.voiceKey,
    ...(render?.lessonStyle ? { lessonStyle: render.lessonStyle } : {}),
  });
  if (!r.ok) return r;
  const clip: CachedClip = { ...r.value, fingerprint, provenance: r.provenance };
  req.store.put(clip);
  return { ok: true, clip, reused: false };
}
