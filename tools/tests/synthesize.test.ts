// T233 (TDD): `soro content synthesize` (contracts/tools-cli.md; FR-010, FR-012, FR-082, FR-084).
// It generates a clip for each approved target-language text item with the language's `tts.json`,
// through the generation cache (T247), records `aiSynthesized` provenance with the fingerprint, and
// queues the clip for review as a drafted `audio` item. Recorded-fixture providers and a fake
// backend only: no network, no paid call.
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createFixtureTts } from '@soro/ai';
import { contentItemSchema, ttsConfigSchema, type ContentItem } from '@soro/content-schema';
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

function setup(opts: { budget?: boolean; tts?: Json | null; estimateUsd?: number } = {}) {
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
    // Queued for review through content_submit_drafts, media path included.
    expect(s.calls).toHaveLength(1);
    expect(s.calls[0]!.url).toContain('/rest/v1/rpc/content_submit_drafts');
    expect(s.calls[0]!.body.items[0]).toMatchObject({
      itemId: 'zz.aA',
      version: 2,
      kind: 'audio',
      contentType: 'audio',
      mediaPath: a.mediaPath,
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
