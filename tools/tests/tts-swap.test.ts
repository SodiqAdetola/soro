// T244, synthetic-language proof (constitution Principle II): switching `zz-synthetic`'s `tts.json`
// from the Google adapter to the ElevenLabs adapter, with another voice, changes only that bundle
// file. The next synthesis goes to the other adapter (both recorded fixtures; no network), every
// clip gets a new fingerprint, and no code changes: the only file that differs afterwards is the
// temporary bundle's `tts.json`, and the repository's working tree is as it was.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createFixtureTts } from '@soro/ai';
import { describe, expect, it } from 'vitest';
import { memoryClipStore, synthesizeCached } from '../src/lib/audio-cache.ts';
import { loadBundle } from '../src/lib/bundle.ts';

const repoRoot = path.resolve(import.meta.dirname, '../..');
const CODE = 'zz-synthetic';

function snapshot(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const e of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const full = path.join(e.parentPath, e.name);
    out.set(
      path.relative(dir, full),
      createHash('sha256').update(readFileSync(full)).digest('hex'),
    );
  }
  return out;
}

const changed = (a: Map<string, string>, b: Map<string, string>) =>
  [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k)).sort();

const gitStatus = () =>
  execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], {
    cwd: repoRoot,
    encoding: 'utf8',
  });

describe('switching the text-to-speech provider is a bundle change only (T244)', () => {
  it('routes to the other adapter and gives every clip a new fingerprint', async () => {
    const contentRoot = mkdtempSync(path.join(tmpdir(), 'soro-tts-swap-'));
    cpSync(path.join(repoRoot, 'content/languages'), path.join(contentRoot, 'languages'), {
      recursive: true,
    });
    const texts = (
      JSON.parse(
        readFileSync(path.join(repoRoot, 'content/fixtures/zz-synthetic-dev/items.json'), 'utf8'),
      ) as { languageCode: string; kind: string; text?: string }[]
    )
      .filter((i) => i.languageCode === CODE && i.kind === 'text' && i.text)
      .map((i) => i.text!);
    expect(texts.length).toBeGreaterThan(3);

    const google = createFixtureTts('google');
    const elevenlabs = createFixtureTts('elevenlabs');
    const providers = { google, elevenlabs };
    const store = memoryClipStore();
    const synthesizeAll = async () => {
      const bundle = loadBundle(contentRoot, CODE);
      if (!bundle.ok) throw new Error(JSON.stringify(bundle.error));
      const fps: string[] = [];
      for (const text of texts) {
        const r = await synthesizeCached({
          tts: bundle.value.tts,
          providers,
          store,
          voiceKey: 'zz-a',
          text,
          speechInput: { kind: 'text' },
        });
        if (!r.ok) throw new Error(r.error);
        fps.push(r.clip.fingerprint);
      }
      return fps;
    };

    const gitBefore = gitStatus();
    const before = await synthesizeAll();
    expect(google.calls.length).toBeGreaterThan(0);
    expect(elevenlabs.calls).toHaveLength(0);
    const googleCalls = google.calls.length;
    const files = snapshot(contentRoot);

    // The switch: edit the bundle file, nothing else.
    const ttsFile = path.join(contentRoot, 'languages', CODE, 'tts.json');
    const tts = JSON.parse(readFileSync(ttsFile, 'utf8'));
    expect(tts.provider).toBe('google');
    writeFileSync(
      ttsFile,
      JSON.stringify(
        {
          ...tts,
          provider: 'elevenlabs',
          model: 'fixture-model-b',
          voices: tts.voices.map((v: { voiceId: string }) => ({
            ...v,
            voiceId: `${v.voiceId}-eleven`,
          })),
        },
        null,
        2,
      ),
    );

    const after = await synthesizeAll();
    expect(google.calls.length).toBe(googleCalls);
    expect(elevenlabs.calls).toHaveLength(new Set(texts.map((t) => t.normalize('NFC'))).size);
    expect(elevenlabs.calls.every((c) => c.voice.voiceId === 'zz-voice-a-eleven')).toBe(true);
    for (const fp of after) expect(before).not.toContain(fp);

    expect(changed(files, snapshot(contentRoot))).toEqual([
      path.join('languages', CODE, 'tts.json'),
    ]);
    expect(gitStatus()).toBe(gitBefore);
  });
});
