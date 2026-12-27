// Spec 002 T026: clips and masters are read only inside the configured roots (courses, drafts,
// clip cache), only for the caller's languages, and a response never contains a file path.
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readClip, readMaster } from '../../src/console-server/media.ts';
import type { Session } from '../../src/console-server/auth.ts';

const session: Session = {
  reviewerId: 'rev-zz-01',
  userId: 'u',
  languages: ['zz-synthetic'],
  isMaintainer: false,
  expiresAt: '2026-12-27T13:00:00.000Z',
};
const FP = 'f'.repeat(64);

function roots() {
  const base = mkdtempSync(path.join(tmpdir(), 'soro-media-'));
  const courses = path.join(base, 'courses');
  const drafts = path.join(base, 'drafts');
  const cache = path.join(base, 'cache');
  for (const [course, lang] of [
    ['zz-course', 'zz-synthetic'],
    ['other-course', 'xx-other'],
  ] as const) {
    mkdirSync(path.join(courses, course, 'media'), { recursive: true });
    writeFileSync(
      path.join(courses, course, 'course.json'),
      JSON.stringify({ courseId: course, targetLanguage: lang }),
    );
    mkdirSync(path.join(drafts, course, 'media'), { recursive: true });
  }
  writeFileSync(path.join(drafts, 'zz-course', 'media', 'zz.w1.clip.v2.wav'), 'DRAFT-CLIP');
  writeFileSync(path.join(courses, 'zz-course', 'media', 'zz.w1.clip.v1.wav'), 'APPROVED-CLIP');
  writeFileSync(path.join(drafts, 'other-course', 'media', 'xx.w1.clip.v1.wav'), 'OTHER');
  writeFileSync(
    path.join(drafts, 'zz-course', 'run-1.json'),
    JSON.stringify({
      items: [
        {
          itemId: 'zz.w1.clip',
          version: 2,
          languageCode: 'zz-synthetic',
          kind: 'audio',
          mediaPath: 'media/zz.w1.clip.v2.wav',
          provenance: {
            origin: 'aiSynthesized',
            fingerprint: FP,
            trim: { method: 'carrierPause' },
          },
        },
      ],
    }),
  );
  mkdirSync(cache, { recursive: true });
  writeFileSync(path.join(cache, `${FP}.wav`), 'MASTER');
  writeFileSync(
    path.join(cache, `${FP}.json`),
    JSON.stringify({ fingerprint: FP, mimeType: 'audio/wav' }),
  );
  return { base, courses, drafts, cache };
}

const text = (r: Awaited<ReturnType<typeof readClip>>) =>
  'bytes' in r ? Buffer.from(r.bytes).toString('utf8') : JSON.stringify(r.body);

describe('console media', () => {
  it('reads a drafted clip, and an approved one from the course', async () => {
    const r = roots();
    const draft = await readClip(r, session, 'zz.w1.clip', 2);
    expect(draft.status).toBe(200);
    expect(text(draft)).toBe('DRAFT-CLIP');
    expect('contentType' in draft && draft.contentType).toBe('audio/wav');
    expect(text(await readClip(r, session, 'zz.w1.clip', 1))).toBe('APPROVED-CLIP');
  });

  it('reads the untrimmed master from the clip cache by the clip’s fingerprint', async () => {
    const r = roots();
    const m = await readMaster(r, session, 'zz.w1.clip', 2);
    expect(m.status).toBe(200);
    expect(text(m)).toBe('MASTER');
  });

  it('a clip that is not there → 404 CLIP_MISSING, saying no path', async () => {
    const r = roots();
    for (const res of [
      await readClip(r, session, 'zz.w1.clip', 9),
      await readMaster(r, session, 'zz.w1.clip', 1),
      await readClip({ courses: r.courses }, session, 'zz.w1.clip', 2),
    ]) {
      expect(res.status).toBe(404);
      expect(text(res)).toContain('CLIP_MISSING');
      expect(text(res)).not.toContain(r.base);
    }
  });

  it('a clip in a language outside the reviewer’s → 403 LANGUAGE_NOT_ALLOWED', async () => {
    const r = roots();
    const res = await readClip(r, session, 'xx.w1.clip', 1);
    expect(res.status).toBe(403);
    expect(text(res)).toContain('LANGUAGE_NOT_ALLOWED');
  });

  it('refuses IDs that could climb out of a root', async () => {
    const r = roots();
    for (const id of ['..', '../zz-course', 'a/b', '.hidden', 'a\\b', '']) {
      const res = await readClip(r, session, id, 1);
      expect([400, 404]).toContain(res.status);
      expect(text(res)).not.toContain(r.base);
    }
  });

  it('does not follow a link out of a root', async () => {
    const r = roots();
    const outside = path.join(r.base, 'secret.wav');
    writeFileSync(outside, 'SECRET');
    symlinkSync(outside, path.join(r.drafts, 'zz-course', 'media', 'zz.w9.clip.v1.wav'));
    const res = await readClip(r, session, 'zz.w9.clip', 1);
    expect(res.status).toBe(404);
    expect(text(res)).not.toContain('SECRET');
  });
});

describe('approved clips by their record', () => {
  it('reads an approved clip through its items.json mediaPath, inside the course only', async () => {
    const r = roots();
    const course = path.join(r.courses, 'zz-course');
    writeFileSync(path.join(course, 'media', 'clipA.m4a'), 'NAMED-CLIP');
    writeFileSync(
      path.join(course, 'items.json'),
      JSON.stringify([
        { itemId: 'zz.aA', version: 1, kind: 'audio', mediaPath: 'media/clipA.m4a' },
        { itemId: 'zz.aEvil', version: 1, kind: 'audio', mediaPath: '../../../secret.m4a' },
      ]),
    );
    writeFileSync(path.join(r.base, 'secret.m4a'), 'SECRET');
    const ok = await readClip(r, session, 'zz.aA', 1);
    expect(text(ok)).toBe('NAMED-CLIP');
    const evil = await readClip(r, session, 'zz.aEvil', 1);
    expect(evil.status).toBe(404);
    expect(text(evil)).not.toContain('SECRET');
  });
});
