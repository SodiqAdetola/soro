// T233 (TDD): `soro content synthesize` (contracts/tools-cli.md; FR-010, FR-012, FR-082, FR-084).
// It generates a clip for each approved target-language text item with the language's `tts.json`,
// through the generation cache (T247), records `aiSynthesized` provenance with the fingerprint, and
// queues the clip for review as a drafted `audio` item. Recorded-fixture providers and a fake
// backend only: no network, no paid call.
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createFixtureTts } from '@soro/ai';
import {
  contentItemSchema,
  ttsConfigSchema,
  ttsVoicesOf,
  type ContentItem,
} from '@soro/content-schema';
import { describe, expect, it } from 'vitest';
import { main, type Io } from '../src/cli.ts';
import {
  envTtsProviders,
  synthesizeCommand,
  type SynthesizeDeps,
} from '../src/commands/synthesize.ts';
import type { FetchFn } from '../src/lib/backend.ts';
import { assignVoice } from '../src/lib/voices.ts';
import { budgetsFor, tempRepo } from './helpers/ai.ts';

const NOW = new Date('2026-12-04T12:00:00Z');
const COURSE = 'zz-synthetic-dev';
const backendEnv = {
  SORO_BACKEND_URL: 'https://project.example',
  SORO_BACKEND_PUBLISHABLE_KEY: 'sb_publishable_x',
  SORO_ADMIN_ACCESS_TOKEN: 'admin-token',
};

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function setup(
  opts: {
    budget?: boolean;
    tts?: Json | null;
    estimateUsd?: number;
    /** Wraps the fixture Google provider's audio (T300: carrier-shaped clips). */
    audioFor?: (text: string) => Uint8Array;
  } = {},
) {
  const root = tempRepo({
    budgets: opts.budget === false ? { limits: [] } : budgetsFor('tts.synthesize'),
  });
  const ttsFile = path.join(root, 'content/languages/zz-synthetic/tts.json');
  const tts = JSON.parse(readFileSync(ttsFile, 'utf8'));
  if (opts.tts !== undefined) {
    writeFileSync(
      ttsFile,
      JSON.stringify(
        opts.tts === null
          ? { languageCode: 'zz-synthetic', provider: 'none' }
          : { ...tts, ...opts.tts },
      ),
    );
  }
  // Drafts are private (T290): outside the (temporary) repository.
  const draftsDir = mkdtempSync(path.join(tmpdir(), 'soro-drafts-'));
  const google = createFixtureTts('google');
  if (opts.estimateUsd !== undefined) {
    Object.assign(google, { estimateCostUsd: () => opts.estimateUsd });
  }
  if (opts.audioFor) {
    const inner = google.synthesize.bind(google);
    google.synthesize = async (req) => {
      const r = await inner(req);
      return r.ok ? { ...r, value: { ...r.value, audio: opts.audioFor!(req.text) } } : r;
    };
  }
  const elevenlabs = createFixtureTts('elevenlabs');
  const calls: { url: string; body: Json }[] = [];
  const fetchFn: FetchFn = async (url, init) => {
    const body = JSON.parse(String(init.body));
    calls.push({ url, body });
    return new Response(JSON.stringify(body.items.length), { status: 200 });
  };
  const deps: SynthesizeDeps = {
    fetchFn,
    providers: () => ({ google, elevenlabs }),
    now: () => NOW,
    newRunId: () => 'run1',
  };
  const env = {
    ...backendEnv,
    SORO_COST_LOG: path.join(root, 'cost.jsonl'),
    SORO_AUDIO_CACHE: path.join(root, 'clips'),
  };
  const ctx = { repoRoot: root, env, homeDir: root };
  const out: string[] = [];
  const io: Io = { out: (s) => out.push(s), err: () => {} };
  const run = (args: string[]) =>
    main(
      ['content', 'synthesize', '--course', COURSE, '--drafts', draftsDir, ...args, '--json'],
      ctx,
      io,
      [synthesizeCommand(deps)],
    );
  const result = () =>
    JSON.parse(out[out.length - 1]!) as { ok: boolean; data?: Json; errors: Json[] };
  const courseFile = (f: string) => path.join(root, 'content/fixtures', COURSE, f);
  const items = () => JSON.parse(readFileSync(courseFile('items.json'), 'utf8')) as Json[];
  const runFile = () =>
    JSON.parse(readFileSync(path.join(draftsDir, COURSE, 'run1.json'), 'utf8')) as {
      items: ContentItem[];
    };
  const bundleTts = () => ttsConfigSchema.parse(JSON.parse(readFileSync(ttsFile, 'utf8')));
  return {
    root,
    draftsDir,
    google,
    elevenlabs,
    calls,
    run,
    result,
    items,
    courseFile,
    runFile,
    bundleTts,
  };
}

describe('soro content synthesize (T233)', () => {
  it('drafts a clip per approved item, with synthesized provenance, and submits it for review', async () => {
    const s = setup();
    expect(await s.run(['--items', 'zz.wA,zz.p2'])).toBe(0);
    const r = s.result();
    expect(r.ok).toBe(true);
    expect(s.google.calls).toHaveLength(2);
    const clips = s.runFile().items;
    expect(clips.map((c) => c.itemId)).toEqual(['zz.aA', 'zz.p2.audio']);
    const source = s.items().find((i) => i.itemId === 'zz.wA')!;
    const [a, b] = clips as [ContentItem, ContentItem];
    // zz.wA already has clip zz.aA (version 1): the new clip is its next version.
    expect(a.version).toBe(2);
    expect(b.version).toBe(1);
    for (const c of clips) {
      expect(contentItemSchema.safeParse(c).success).toBe(true);
      expect(c).toMatchObject({ kind: 'audio', languageCode: 'zz-synthetic', withdrawn: false });
      expect(c.approval.status).toBe('drafted');
      const media = path.join(s.draftsDir, COURSE, c.mediaPath!);
      expect(existsSync(media)).toBe(true);
      expect(readFileSync(media).length).toBe(c.bytes);
    }
    expect(a.text).toBe(source.text);
    const assigned = assignVoice(s.bundleTts(), 'zz.wA')!;
    expect(a.provenance).toMatchObject({
      origin: 'aiSynthesized',
      provider: 'google',
      model: 'fixture-model-a',
      voiceId: assigned.voiceId,
      voiceName: assigned.character,
      voiceKey: assigned.key,
      speechInput: { kind: 'text' },
      sourceItemId: 'zz.wA',
      sourceItemVersion: 1,
      createdAt: '2026-12-04T12:00:00Z',
    });
    expect((a.provenance as Json).fingerprint).toMatch(/^[0-9a-f]{64}$/);
    // Queued for review through content_submit_drafts, with the file's path, fingerprint and size.
    expect(s.calls).toHaveLength(1);
    expect(s.calls[0]!.url).toContain('/rest/v1/rpc/content_submit_drafts');
    expect(s.calls[0]!.body.items[0]).toMatchObject({
      itemId: 'zz.aA',
      version: 2,
      kind: 'audio',
      contentType: 'audio',
      mediaPath: a.mediaPath,
      sha256: a.sha256,
      bytes: a.bytes,
    });
    // Every provider call is in the cost log, with its fingerprint.
    const log = readFileSync(path.join(s.root, 'cost.jsonl'), 'utf8').trim().split('\n');
    expect(log.map((l) => JSON.parse(l).task)).toEqual(['tts.synthesize', 'tts.synthesize']);
    expect(JSON.parse(log[0]!).clipFingerprint).toBe((a.provenance as Json).fingerprint);
  });

  it('makes no provider call for a clip it has made before (the generation cache)', async () => {
    const s = setup();
    await s.run(['--items', 'zz.wA', '--local-only']);
    expect(s.google.calls).toHaveLength(1);
    await s.run(['--items', 'zz.wA', '--local-only']);
    expect(s.google.calls).toHaveLength(1);
    expect(s.result().data).toMatchObject({ generated: 0, reused: 1 });
  });

  it('skips an item whose current clip already has the same fingerprint', async () => {
    const s = setup();
    await s.run(['--items', 'zz.p2', '--local-only']);
    const clip = s.runFile().items[0]!;
    // The clip was approved and brought into the course (by review and content pull).
    const items = s.items();
    items.find((i) => i.itemId === 'zz.p2')!.audioItemId = clip.itemId;
    items.push({ ...clip, approval: items.find((i) => i.itemId === 'zz.aA')!.approval });
    writeFileSync(s.courseFile('items.json'), JSON.stringify(items));
    expect(await s.run(['--items', 'zz.p2', '--local-only'])).toBe(0);
    expect(s.result().data).toMatchObject({ drafted: 0, unchanged: ['zz.p2'] });
  });

  it.each([
    ['an unknown item', 'zz.nope', 'ITEM_NOT_FOUND'],
    ['a base-language item', 'en.wA', 'NOT_TARGET_TEXT'],
    ['an image', 'zz.picA', 'NOT_TARGET_TEXT'],
    ['a sentence with a blank', 'zz.blank1', 'NOT_SPOKEN'],
  ])('refuses %s', async (_name, id, code) => {
    const s = setup();
    expect(await s.run(['--items', id])).toBe(1);
    expect(s.result().errors.map((e) => e.code)).toContain(code);
    expect(s.google.calls).toHaveLength(0);
  });

  it('refuses an item that is not approved, or withdrawn', async () => {
    const s = setup();
    const items = s.items();
    items.find((i) => i.itemId === 'zz.wB')!.approval = { status: 'drafted', baseline: 'x' };
    Object.assign(
      items.find((i) => i.itemId === 'zz.wC')!,
      { withdrawn: true },
    );
    writeFileSync(s.courseFile('items.json'), JSON.stringify(items));
    expect(await s.run(['--items', 'zz.wB,zz.wC'])).toBe(1);
    expect(s.result().errors.map((e) => e.code)).toEqual(['ITEM_NOT_APPROVED', 'ITEM_WITHDRAWN']);
    expect(s.google.calls).toHaveLength(0);
  });

  it('refuses a language with no provider, and an unconfirmed voice, before any call', async () => {
    const none = setup({ tts: null });
    expect(await none.run(['--items', 'zz.wA'])).toBe(1);
    expect(none.result().errors[0]!.code).toBe('NO_TTS_PROVIDER');
    const placeholder = {
      key: 'zz-a',
      character: 'Z',
      role: 'r',
      voiceId: 'TO_CONFIRM',
      design: 'd',
      style: null,
    };
    const unconfirmed = setup({ tts: { voices: [placeholder] } });
    expect(await unconfirmed.run(['--items', 'zz.wA'])).toBe(1);
    expect(unconfirmed.result().errors[0]!.code).toBe('VOICE_NOT_CONFIRMED');
    expect(unconfirmed.google.calls).toHaveLength(0);
  });

  it('uses whichever provider tts.json names', async () => {
    const s = setup({ tts: { provider: 'elevenlabs' } });
    expect(await s.run(['--items', 'zz.wA', '--local-only'])).toBe(0);
    expect(s.google.calls).toHaveLength(0);
    expect(s.elevenlabs.calls).toHaveLength(1);
  });

  it('refuses phoneme input while the voice accepts no phoneme format', async () => {
    const s = setup();
    expect(await s.run(['--items', 'zz.wA', '--input', 'phonemes'])).toBe(1);
    expect(s.result().errors[0]!.code).toBe('PHONEMES_NOT_SUPPORTED');
  });

  it('checks the adapter’s cost estimate against the budget before each call', async () => {
    const s = setup({ estimateUsd: 6 }); // the cap is $5 a month
    expect(await s.run(['--items', 'zz.wA'])).toBe(1);
    expect(s.result().errors[0]!.code).toBe('BUDGET_EXCEEDED');
    expect(s.google.calls).toHaveLength(0);
    const cheap = setup({ estimateUsd: 0.001 });
    expect(await cheap.run(['--items', 'zz.wA', '--local-only'])).toBe(0);
    expect(cheap.google.calls).toHaveLength(1);
  });

  it('fails closed with no tts.synthesize budget', async () => {
    const s = setup({ budget: false });
    expect(await s.run(['--items', 'zz.wA'])).toBe(1);
    expect(s.result().errors[0]!.code).toBe('BUDGET_EXCEEDED');
    expect(s.google.calls).toHaveLength(0);
  });

  // FR-106: several voices, still one clip per item.
  it('gives each item one voice from its ID, balanced, with one clip per item', async () => {
    const three = (v: Json[]) => [
      ...v,
      { ...v[0], key: 'zz-c', character: 'Zed C', voiceId: 'zz-voice-c' },
    ];
    const base = setup().bundleTts() as unknown as { voices: Json[] };
    const s = setup({ tts: { voices: three(base.voices) } });
    const ids = ['zz.wA', 'zz.wB', 'zz.wC', 'zz.p2'];
    expect(await s.run(['--items', ids.join(','), '--local-only'])).toBe(0);
    expect(s.google.calls).toHaveLength(ids.length);
    const tts = s.bundleTts();
    const clips = s.runFile().items;
    clips.forEach((c, i) => {
      const v = assignVoice(tts, ids[i]!)!;
      expect(c.provenance).toMatchObject({ voiceKey: v.key, voiceId: v.voiceId });
      expect(s.google.calls[i]!.voice.voiceId).toBe(v.voiceId);
    });
  });

  it('a new version of a clip keeps the voice its current clip records', async () => {
    const s = setup();
    const tts = s.bundleTts();
    const natural = assignVoice(tts, 'zz.wA')!.key;
    const other = natural === 'zz-a' ? 'zz-b' : 'zz-a';
    const items = s.items();
    const current = items.find((i) => i.itemId === 'zz.aA')!;
    current.provenance = { ...current.provenance, voiceKey: other };
    writeFileSync(s.courseFile('items.json'), JSON.stringify(items));
    expect(await s.run(['--items', 'zz.wA', '--local-only'])).toBe(0);
    expect(s.runFile().items[0]!.provenance).toMatchObject({ voiceKey: other });
  });

  it('with no adapter registered, refuses without a call (no live provider before T245)', async () => {
    const s = setup();
    const out: string[] = [];
    const code = await main(
      ['content', 'synthesize', '--course', COURSE, '--items', 'zz.wA', '--json'],
      {
        repoRoot: s.root,
        env: {
          ...backendEnv,
          SORO_AUDIO_CACHE: path.join(s.root, 'c'),
          SORO_DRAFTS_ROOT: s.draftsDir,
        },
        homeDir: s.root,
      },
      { out: (x) => out.push(x), err: () => {} },
      [
        synthesizeCommand({
          fetchFn: async () => new Response('0'),
          providers: () => ({}),
          now: () => NOW,
          newRunId: () => 'r',
        }),
      ],
    );
    expect(code).toBe(1);
    expect(JSON.parse(out.at(-1)!).errors[0].code).toBe('PROVIDER_NOT_REGISTERED');
  });
});

// T245: a paid call needs both AI_LIVE=1 and GEMINI_API_KEY; ElevenLabs is never live.
describe('envTtsProviders (T245)', () => {
  const repoRoot = path.resolve(import.meta.dirname, '../..');
  const ctx = (env: Record<string, string>) => ({ repoRoot, env, homeDir: repoRoot });
  const refuse = async () => {
    throw new Error('no network in tests');
  };

  it.each([
    ['nothing set', {}],
    ['only AI_LIVE=1', { AI_LIVE: '1' }],
    ['only the key', { GEMINI_API_KEY: 'k' }],
    ['the key with AI_LIVE=0', { AI_LIVE: '0', GEMINI_API_KEY: 'k' }],
  ])('registers no live adapter with %s', (_n, env) => {
    expect(envTtsProviders(ctx(env), refuse)).toEqual({});
  });

  it('registers only the Google adapter with AI_LIVE=1 and the key', () => {
    const p = envTtsProviders(ctx({ AI_LIVE: '1', GEMINI_API_KEY: 'k' }), refuse);
    expect(Object.keys(p)).toEqual(['google']);
    expect(
      p.google!.estimateCostUsd!({
        text: 'ọkọ̀',
        voice: {
          provider: 'google',
          model: 'gemini-3.8-flash-tts',
          voiceId: 'voice_hnw6tcazuaqa',
          style: null,
          sampleRateHz: 24000,
          phoneticInput: { supported: false, formats: [] },
        },
      }),
    ).toBeLessThan(0.01);
  });

  it('SORO_AI_FIXTURES registers recorded fixtures under every name, never live', () => {
    const p = envTtsProviders(ctx({ SORO_AI_FIXTURES: '1', AI_LIVE: '1', GEMINI_API_KEY: 'k' }));
    expect(Object.keys(p).sort()).toEqual(['elevenlabs', 'google']);
    expect(p.google).not.toHaveProperty('estimateCostUsd');
  });
});

// T300 (TDD): pronunciation settings. Forms are spoken inside the carrier phrase and trimmed at the
// pause; sentences are spoken whole; the lesson style goes with both; takes become versions; and
// the text gate refuses anything but the approved, NFC form with the profile's marks.
describe('soro content synthesize: pronunciation (T300)', () => {
  const RATE = 24000;
  /** [seconds, amplitude] segments as a 16-bit mono WAV (a 200 Hz tone, or silence). */
  const wavOf = (segs: [number, number][]) => {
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
  };
  // A carrier clip: lead-in 0.6 s, pause 0.35 s, word 0.4 s. Anything else: 0.8 s of speech.
  const carrierShaped = (text: string) =>
    text.startsWith('la… ')
      ? wavOf([
          [0.6, 0.5],
          [0.35, 0],
          [0.4, 0.5],
        ])
      : wavOf([[0.8, 0.5]]);
  const pronunciation = { carrierPhrase: 'la… {word}.', lessonStyle: 'Mark every tone.' };

  it('speaks a form in the carrier phrase, trims it, and records the cut', async () => {
    const s = setup({ tts: { pronunciation }, audioFor: carrierShaped });
    expect(await s.run(['--items', 'zz.wA', '--local-only'])).toBe(0);
    const source = s.items().find((i) => i.itemId === 'zz.wA')!;
    expect(s.google.calls[0]).toMatchObject({
      text: `la… ${source.text}.`,
      lessonStyle: 'Mark every tone.',
    });
    const [clip] = s.runFile().items as [ContentItem];
    expect(clip.text).toBe(source.text);
    expect(clip.provenance).toMatchObject({
      trim: { method: 'carrierPause', pauseStartSec: 0.6, pauseEndSec: 0.95, cutSec: 0.91 },
      settings: {
        carrierPhrase: 'la… {word}.',
        lessonStyle: 'Mark every tone.',
        temperature: 1,
      },
    });
    const media = readFileSync(path.join(s.draftsDir, COURSE, clip.mediaPath!));
    expect((media.length - 44) / 2).toBe(Math.round((1.35 - 0.91) * RATE));
    expect(clip.bytes).toBe(media.length);
  });

  it('speaks a sentence whole, with the lesson style and no trim', async () => {
    const s = setup({ tts: { pronunciation }, audioFor: carrierShaped });
    expect(await s.run(['--items', 'zz.p2', '--local-only'])).toBe(0);
    const source = s.items().find((i) => i.itemId === 'zz.p2')!;
    expect(s.google.calls[0]).toMatchObject({ text: source.text, lessonStyle: 'Mark every tone.' });
    const [clip] = s.runFile().items as [ContentItem];
    expect(clip.provenance).not.toHaveProperty('trim');
    expect((clip.provenance as Json).settings).not.toHaveProperty('carrierPhrase');
  });

  it('a form with no clear pause is not drafted: it is reported for review', async () => {
    const s = setup({ tts: { pronunciation }, audioFor: () => wavOf([[1.2, 0.5]]) });
    expect(await s.run(['--items', 'zz.wA,zz.p2', '--local-only'])).toBe(0);
    const r = s.result() as Json;
    expect(s.runFile().items.map((c) => (c.provenance as Json).sourceItemId)).toEqual(['zz.p2']);
    expect(r.data.needsReview).toEqual([{ itemId: 'zz.wA', reason: 'NO_CLEAR_PAUSE' }]);
    expect(r.warnings).toContainEqual(
      expect.objectContaining({ code: 'NO_CLEAR_PAUSE', itemId: 'zz.wA' }),
    );
  });

  it('flags a clip much longer than its text, for review, and still drafts it', async () => {
    const s = setup({ tts: { pronunciation }, audioFor: () => wavOf([[10, 0.5]]) });
    expect(await s.run(['--items', 'zz.p2', '--local-only'])).toBe(0);
    const r = s.result() as Json;
    expect(s.runFile().items).toHaveLength(1);
    expect(r.data.needsReview).toEqual([
      { itemId: 'zz.p2', reason: 'CLIP_TOO_LONG', seconds: 10, maxSeconds: expect.any(Number) },
    ]);
    expect(r.warnings).toContainEqual(
      expect.objectContaining({ code: 'CLIP_TOO_LONG', itemId: 'zz.p2' }),
    );
  });

  it('makes each take a version of the audio item, for the reviewer to choose from', async () => {
    const s = setup({
      tts: { pronunciation: { ...pronunciation, takes: 2 } },
      audioFor: carrierShaped,
    });
    expect(await s.run(['--items', 'zz.wA', '--local-only'])).toBe(0);
    const clips = s.runFile().items;
    expect(clips.map((c) => [c.itemId, c.version])).toEqual([
      ['zz.aA', 2],
      ['zz.aA', 3],
    ]);
    expect(clips.map((c) => (c.provenance as Json).take)).toEqual([
      { index: 1, of: 2 },
      { index: 2, of: 2 },
    ]);
    expect(new Set(clips.map((c) => (c.provenance as Json).fingerprint)).size).toBe(2);
    expect(s.google.calls).toHaveLength(2);
  });

  it('without a pronunciation block, speaks the form alone as before', async () => {
    const s = setup();
    await s.run(['--items', 'zz.wA', '--local-only']);
    const source = s.items().find((i) => i.itemId === 'zz.wA')!;
    expect(s.google.calls[0]!.text).toBe(source.text);
    expect(s.google.calls[0]).not.toHaveProperty('lessonStyle');
  });

  it.each([
    ['a mark the profile does not list', (t: string) => `${t}\u0303`],
    ['text that is not NFC', (t: string) => `${t}e\u0301`],
  ])('refuses %s before any call (TEXT_NOT_APPROVED_FORM)', async (_n, change) => {
    const s = setup();
    const items = s.items();
    const item = items.find((i) => i.itemId === 'zz.wA')!;
    item.text = change(item.text);
    writeFileSync(s.courseFile('items.json'), JSON.stringify(items));
    expect(await s.run(['--items', 'zz.wA', '--local-only'])).not.toBe(0);
    expect(s.result().errors[0]).toMatchObject({ code: 'TEXT_NOT_APPROVED_FORM', itemId: 'zz.wA' });
    expect(s.google.calls).toHaveLength(0);
  });
});

// Decided 2026-12-27: a character's name is shown plain and spoken from its marked form (the
// profile's properNames), and a character introducing themselves speaks in their own voice.
describe('soro content synthesize: characters’ names', () => {
  const NAME = { display: 'דן'.normalize('NFC'), spoken: 'דָן'.normalize('NFC') };
  /** The sentence zz.p2 with `extra` appended, and the profile's name given `voiceKey`. */
  function named(extra: string, opts: { voiceKey?: string; tts?: Json } = {}) {
    const s = setup(opts.tts ? { tts: opts.tts } : {});
    const list = s.items();
    const p2 = list.find((i) => i.itemId === 'zz.p2')!;
    const text = `${p2.text} ${extra}`.normalize('NFC');
    p2.text = text;
    writeFileSync(s.courseFile('items.json'), JSON.stringify(list, null, 2));
    const profileFile = path.join(s.root, 'content/languages/zz-synthetic/profile.json');
    const profile = JSON.parse(readFileSync(profileFile, 'utf8'));
    profile.properNames = [{ ...NAME, ...(opts.voiceKey ? { voiceKey: opts.voiceKey } : {}) }];
    writeFileSync(profileFile, JSON.stringify(profile));
    return { s, text };
  }

  it('speaks the name in its marked form and records it as the clip’s speech input', async () => {
    const { s, text } = named(NAME.display);
    expect(await s.run(['--items', 'zz.p2', '--local-only'])).toBe(0);
    const spoken = text.replace(new RegExp(`${NAME.display}$`, 'u'), NAME.spoken);
    expect(s.google.calls[0]).toMatchObject({ text: spoken });
    const [clip] = s.runFile().items as [ContentItem];
    expect(clip.text).toBe(text);
    expect(clip.provenance).toMatchObject({ speechInput: { kind: 'text', text: spoken } });
  });

  it('records no spoken text when nothing in the item is a name', async () => {
    const s = setup();
    expect(await s.run(['--items', 'zz.p2', '--local-only'])).toBe(0);
    const [clip] = s.runFile().items as [ContentItem];
    expect(clip.provenance).toMatchObject({ speechInput: { kind: 'text' } });
    expect((clip.provenance as Json).speechInput).not.toHaveProperty('text');
  });

  it('a character introducing themselves speaks in their own voice', async () => {
    const base = setup();
    const usual = assignVoice(base.bundleTts(), 'zz.p2')!.key;
    const own = ttsVoicesOf(base.bundleTts()).find((v) => v.key !== usual)!.key;
    const { s } = named(`שם ${NAME.display}`, {
      voiceKey: own,
      tts: { selfIntroductions: ['שם {name}'] },
    });
    expect(await s.run(['--items', 'zz.p2', '--local-only'])).toBe(0);
    const [clip] = s.runFile().items as [ContentItem];
    expect(clip.provenance).toMatchObject({ voiceKey: own });
    // Without the introduction line, the usual voice.
    const { s: plain } = named(NAME.display, { voiceKey: own });
    expect(await plain.run(['--items', 'zz.p2', '--local-only'])).toBe(0);
    expect((plain.runFile().items[0] as ContentItem).provenance).toMatchObject({ voiceKey: usual });
  });
});
