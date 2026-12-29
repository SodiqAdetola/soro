// Spec 002 T050 (SC-005; FR-020 to FR-023; data-model.md `AudioReviewEntry`): the audio review list
// makes exactly the backend requests of `soro review queue --by sentence --pass audio`, and its
// entries are that output for the unit: each clip with its approved text, its takes (voice,
// take number, trim from provenance) and flags, played through bridge media paths only. Clips of
// an item whose text is not fully approved are not offered.
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { OPERATIONS } from '../../src/console-server/routes.ts';
import { fakeSupabase, reviewerToken, USERS } from './auth-fixtures.ts';
import { outcomeOf, testApi } from './bridge.ts';
import { reviewCommands } from '../../src/commands/review.ts';
import { toAudioReviewEntries } from '../../src/console-server/ops/audio-review.ts';
import { buildConsoleFixtures, COURSE_ID } from '../fixtures/console/build.ts';
import { contentBackend, contentHandler } from './content-backend.ts';
import { parity } from './parity.ts';
import { repoRoot } from './bridge.ts';

const seed = () => buildConsoleFixtures().rows;
const setup = () => ({ courses: buildConsoleFixtures().courses });

type Take = {
  itemId: string;
  version: number;
  takeIndex?: number;
  of?: number;
  status: string;
  voiceName: string;
  clipUrl: string;
  masterUrl?: string;
  trim?: { cutSec: number };
};
type Entry = {
  ownerKind: string;
  ownerId: string;
  text: { itemId: string; text: string };
  takes: Take[];
  flags: { checkId: string; verdict: string; details: string[] }[];
};

async function list(unitId: string) {
  return parity({
    argv: ['review', 'queue', '--by', 'sentence', '--pass', 'audio', '--course', COURSE_ID],
    request: { method: 'GET', path: `/courses/${COURSE_ID}/units/${unitId}/review?pass=audio` },
    commands: (f) => reviewCommands(f),
    freshBackend: contentBackend(seed),
    setup,
  });
}

describe('audio review list (GET …/review?pass=audio)', () => {
  it('makes the CLI’s backend requests; entries are its output for the unit', async () => {
    const r = await list('u2');
    expect(r.bridge.calls).toEqual(r.cli.calls);
    const expected = toAudioReviewEntries(r.cli.outcome.data as never, {
      courseDir: `${setup().courses}/${COURSE_ID}`,
      unitId: 'u2',
      repoRoot,
    });
    expect(r.bridge.outcome).toEqual({ ok: true, data: expected, errors: [], warnings: [] });
  });

  it('shows the clip beside its approved text, with every take in review, its voice and trim', async () => {
    const r = await list('u2');
    const entries = r.bridge.outcome.data as Entry[];
    expect(entries).toHaveLength(1);
    const e = entries[0]!;
    expect(e).toMatchObject({
      ownerKind: 'learningItem',
      ownerId: 'li.wG',
      text: { itemId: 'zz.wG' },
    });
    expect(e.takes.map((t) => [t.version, t.takeIndex, t.of, t.status])).toEqual([
      [2, 1, 3, 'in_review'],
      [3, 2, 3, 'in_review'],
      [4, 3, 3, 'in_review'],
    ]);
    expect(e.takes.every((t) => t.voiceName === 'Fixture Voice')).toBe(true);
    expect(e.takes[0]!.clipUrl).toBe('/local/v1/media/clip/zz.aG/2');
    expect(e.takes[1]!.masterUrl).toBe('/local/v1/media/master/zz.aG/3');
    expect(e.takes[1]!.trim).toMatchObject({ cutSec: 1.05 });
    expect(e.takes[0]!.masterUrl).toBeUndefined();
    expect(JSON.stringify(entries)).not.toMatch(/\/(tmp|var|private|Users)\//);
  });

  // 2026-12-29: a word that is also a sentence's tile was listed twice, so its second approval was
  // refused; and a flag was only the check's name.
  it('lists a word’s clip once, under the word, with what each failed check said', () => {
    const clip = (checks: unknown[]) => ({
      role: 'clip',
      itemId: 'zz.aG',
      of: 'zz.wG',
      text: 'x',
      languageCode: 'zz-synthetic',
      takes: [
        {
          itemId: 'zz.aG',
          version: 1,
          status: 'in_review',
          voice: { voiceName: 'Zed A' },
          validation: { checks },
        },
      ],
    });
    const checks = [
      { checkId: 'nfc', verdict: 'pass' },
      {
        checkId: 'audio-length',
        verdict: 'fail',
        details: [{ message: 'CLIP_TOO_LONG' }],
      },
      // An integrity check is the system's business, never the reviewer's (2026-12-29).
      { checkId: 'schema', verdict: 'fail', details: [{ message: 'sha256: mediaFieldRequired' }] },
    ];
    const opts = { courseDir: `${setup().courses}/${COURSE_ID}`, unitId: 'u2', repoRoot };
    const sentenceId = 's.p4';
    const own = { learningItemId: 'li.wG', parts: [clip(checks)] };
    const tile = { sentenceId, parts: [clip(checks)] };
    const flags = [{ checkId: 'audio-length', verdict: 'fail', details: ['CLIP_TOO_LONG'] }];
    for (const units of [
      [tile, own],
      [own, tile],
    ]) {
      const entries = toAudioReviewEntries(units as never, opts);
      expect(entries).toEqual([expect.objectContaining({ ownerId: 'li.wG', flags })]);
    }
    expect(toAudioReviewEntries([tile, tile] as never, opts)).toHaveLength(1);
  });

  it('offers no clips for an item whose text is not fully approved (FR-020)', async () => {
    const r = await list('u1');
    expect(r.bridge.calls).toEqual(r.cli.calls);
    const ids = (r.bridge.outcome.data as Entry[]).map((e) => e.ownerId);
    for (const notApproved of ['li.wA', 'li.wB', 'li.wC', 'li.wD', 'li.wE', 'li.wF', 's.p1']) {
      expect(ids).not.toContain(notApproved);
    }
  });
});

describe('a language with no text-to-speech provider', () => {
  it('has no audio review (NO_TTS_PROVIDER), and runs nothing', async () => {
    // A no-audio variant of the synthetic language: its tts.json provider is "none".
    const root = mkdtempSync(path.join(tmpdir(), 'soro-no-audio-'));
    cpSync(path.join(repoRoot, 'content/languages'), path.join(root, 'content/languages'), {
      recursive: true,
    });
    const tts = path.join(root, 'content/languages/zz-synthetic/tts.json');
    writeFileSync(tts, JSON.stringify({ languageCode: 'zz-synthetic', provider: 'none' }));
    const handler = contentHandler(seed());
    const backend = fakeSupabase(USERS, (c) => handler(c));
    const call = testApi({
      fetch: backend.fetchFn,
      commands: reviewCommands(backend.fetchFn),
      operations: OPERATIONS,
      roots: setup(),
    });
    // testApi takes the repository root from bridge.ts; the variant needs its own.
    const api = (await import('./bridge.ts')).testApiAt(root, {
      fetch: backend.fetchFn,
      commands: reviewCommands(backend.fetchFn),
      operations: OPERATIONS,
      roots: setup(),
    });
    const r = await api('GET', `/courses/${COURSE_ID}/units/u2/review?pass=audio`, reviewerToken);
    expect(outcomeOf(r)).toMatchObject({ ok: false, errors: [{ code: 'NO_TTS_PROVIDER' }] });
    expect(backend.calls.filter((c) => c.url.includes('content_items'))).toEqual([]);
    // With the real bundle the unit has clips.
    expect(
      outcomeOf(
        await call('GET', `/courses/${COURSE_ID}/units/u2/review?pass=audio`, reviewerToken),
      ).ok,
    ).toBe(true);
  });
});
