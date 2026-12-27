// T047: the pack reader refuses any pack that fails verification.
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { generateSecretKey, publicKeyFor, signManifest } from '@soro/content-schema';
import { readInstalledPack, type PackFileSource } from '../../src/packs/reader.ts';
import { TRUSTED_KEYS } from '../../src/packs/trusted-keys.ts';

const nodeSource: PackFileSource = {
  async listFiles(dir) {
    const walk = (rel: string): string[] =>
      readdirSync(path.join(dir, rel)).flatMap((n) => {
        const r = rel ? `${rel}/${n}` : n;
        return statSync(path.join(dir, r)).isDirectory() ? walk(r) : [r];
      });
    return walk('');
  },
  async readFile(dir, rel) {
    return new Uint8Array(readFileSync(path.join(dir, rel)));
  },
};

const secretKey = generateSecretKey();
const keys = [{ keyId: 'k1', publicKey: publicKeyFor(secretKey) }];
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

const item = (itemId: string, text: string, languageCode = 'zz-synthetic') => ({
  itemId,
  version: 1,
  languageCode,
  kind: 'text',
  text,
  provenance: {
    origin: 'humanAuthored',
    author: 'fixture-author',
    createdAt: '2026-11-28T12:00:00Z',
  },
  approval: {
    status: 'approved',
    baseline: 'x',
    validation: {
      runId: `run.${itemId}`,
      itemId,
      itemVersion: 1,
      at: '2026-11-28T12:00:00Z',
      score: 1,
      verdict: 'approve',
      checks: [{ checkId: 'nfc', adapter: 'core', adapterVersion: '1', verdict: 'pass', score: 1 }],
    },
    approver: { kind: 'human', reviewerId: 'fixture-reviewer' },
    policy: {
      policyId: `${languageCode}.approval`,
      policyVersion: 1,
      contentType: 'text',
      mode: 'shadow',
    },
    approvedAt: '2026-11-28T12:00:00Z',
  },
  withdrawn: false,
});

/** An approved audio item with transcript `text` (its file is not read by the reader). */
const clip = (itemId: string, text: string) => {
  const base = item(itemId, text);
  return {
    ...base,
    kind: 'audio',
    mediaPath: 'media/x.webp',
    sha256: sha('img'),
    bytes: 3,
    // Audio is always AI-synthesised from its text item (T233).
    provenance: {
      origin: 'aiSynthesized',
      provider: 'fixture',
      model: 'fixture-tts',
      voiceId: 'fixture-voice',
      voiceName: 'Fixture Voice',
      voiceLocale: 'und',
      settings: {},
      speechInput: { kind: 'text' },
      sourceItemId: itemId,
      sourceItemVersion: 1,
      fingerprint: sha(`tts:${text}`),
      createdAt: '2026-11-28T12:00:00Z',
    },
    approval: { ...base.approval, policy: { ...base.approval.policy, contentType: 'audio' } },
  };
};

function writePack(): string {
  const ids = Array.from({ length: 10 }, (_, i) => `ex${i}`);
  const lesson = {
    lesson: { lessonId: 'l1', unitId: 'u1', order: 1, exerciseIds: ids },
    exercises: ids.map((exerciseId, i) => ({
      exerciseId,
      type: 'chooseTranslation',
      modality: 'readWrite',
      promptItemIds: [i === 0 ? 'zz.gone' : 'zz.a'],
      optionItemIds: [],
      accepted: [{ text: 'test', itemId: 'en.a' }],
      dependsOnItemIds: [i === 0 ? 'zz.gone' : 'zz.a', 'en.a'],
    })),
    // Each target-language prompt has its clip (FR-082; T236).
    items: [
      item('en.a', 'test', 'en'),
      { ...item('zz.a', '\u05D1'), audioItemId: 'zz.a.clip' },
      { ...item('zz.gone', '\u05DB'), audioItemId: 'zz.gone.clip' },
      clip('zz.a.clip', '\u05D1'),
      clip('zz.gone.clip', '\u05DB'),
    ],
    learningItems: [],
    tips: [],
  };
  const dir = mkdtempSync(path.join(tmpdir(), 'soro-pack-'));
  const lessonJson = JSON.stringify(lesson);
  writeFileSync(path.join(dir, 'lesson.json'), lessonJson);
  mkdirSync(path.join(dir, 'media'));
  writeFileSync(path.join(dir, 'media/x.webp'), 'img');
  const files = [
    { path: 'lesson.json', sha256: sha(lessonJson), bytes: Buffer.byteLength(lessonJson) },
    { path: 'media/x.webp', sha256: sha('img'), bytes: 3 },
  ];
  const manifest = {
    packFormat: 1,
    packId: 'zz.u1.l1',
    packVersion: 1,
    courseId: 'zz',
    lessonId: 'l1',
    profile: { languageCode: 'zz-synthetic', version: '1.0.0' },
    builtAt: '2026-11-28T12:00:00Z',
    releaseKeyId: 'k1',
    totalBytes: files.reduce((n, f) => n + f.bytes, 0),
    files,
    items: lesson.items.map((i) => ({
      itemId: i.itemId,
      version: 1,
      status: 'approved',
      origin: i.provenance.origin,
      policy: { policyId: i.approval.policy.policyId, policyVersion: 1 },
    })),
  };
  writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
  writeFileSync(path.join(dir, 'manifest.sig'), signManifest(manifest, secretKey));
  return dir;
}

const read = (dir: string, withdrawn: string[] = [], trustedKeys = keys) =>
  readInstalledPack(dir, { source: nodeSource, withdrawnItemIds: new Set(withdrawn), trustedKeys });
const code = (r: Awaited<ReturnType<typeof read>>) => (r.ok ? 'ok' : r.error.code);

describe('readInstalledPack', () => {
  it('reads a valid pack and exposes the lesson, exercises and items', async () => {
    const r = await read(writePack());
    expect(code(r)).toBe('ok');
    if (r.ok) {
      expect(r.pack.lesson.lesson.lessonId).toBe('l1');
      expect(r.pack.lesson.exercises).toHaveLength(10);
      expect(r.pack.lesson.items.map((i) => i.itemId)).toEqual([
        'en.a',
        'zz.a',
        'zz.gone',
        'zz.a.clip',
        'zz.gone.clip',
      ]);
    }
  });

  it('refuses a tampered file', async () => {
    const dir = writePack();
    writeFileSync(path.join(dir, 'media/x.webp'), 'IMG');
    expect(code(await read(dir))).toBe('HASH_MISMATCH');
  });

  it('refuses a pack signed by a key the app does not trust', async () => {
    expect(
      code(
        await read(
          writePack(),
          [],
          [{ keyId: 'k1', publicKey: publicKeyFor(generateSecretKey()) }],
        ),
      ),
    ).toBe('SIGNATURE_INVALID');
    expect(code(await read(writePack(), [], []))).toBe('UNKNOWN_KEY');
  });

  it('refuses a pack with a missing or unreadable manifest', async () => {
    const dir = writePack();
    writeFileSync(path.join(dir, 'manifest.json'), '{not json');
    expect(code(await read(dir))).toBe('MANIFEST_INVALID');
    expect(code(await read(path.join(tmpdir(), 'does-not-exist-soro')))).toBe('PACK_UNREADABLE');
  });

  it('reports exercises that depend on withdrawn items (FR-013)', async () => {
    const r = await read(writePack(), ['zz.gone']);
    expect(r.ok && r.pack.withdrawnExerciseIds).toEqual(['ex0']);
  });

  it('trusts the release keys in content/keys/release-keys.json by default (none yet)', async () => {
    expect(TRUSTED_KEYS).toEqual([]);
    const r = await readInstalledPack(writePack(), {
      source: nodeSource,
      withdrawnItemIds: new Set(),
    });
    expect(code(r)).toBe('UNKNOWN_KEY');
  });
});
