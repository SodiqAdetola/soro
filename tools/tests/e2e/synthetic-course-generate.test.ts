// T256 (TDD): `soro course generate` and its build rules, proved on a synthetic designed course
// (contracts/tools-cli.md; contracts/lesson-pack.md; FR-087, FR-092; SC-030). A zz-synthetic plan,
// items and sentences become a course that builds, verifies and plays to the end; an edited second
// section leaves the first buildable (and the edited one too, from its approved version in git);
// withdrawing a source holds only its unit. No AI and no network.
import path from 'node:path';
import { designHash, publicKeyFor, verifyPack, type Exercise } from '@soro/content-schema';
import { createLessonSession } from '@soro/engine';
import { describe, expect, it } from 'vitest';
import { loadGenerationInput } from '../../src/commands/course-generate.ts';
import { readPackDir } from '../../src/lib/pack-files.ts';
import {
  ALL_PACKS,
  designed,
  key,
  read,
  secretKey,
  write,
  type Json,
} from '../helpers/designed-course.ts';

describe('soro course generate (T256)', () => {
  it('a synthetic plan becomes a course that builds, verifies and plays to the end', async () => {
    const d = designed();
    const g = await d.generate();
    expect(g.errors).toEqual([]);
    const course = read(path.join(d.courseDir, 'course.json'));
    expect(course.sections.map((s: Json) => s.designHash)).toEqual(
      d.plan.sections.map((s: Json) => designHash(s)),
    );
    expect(course.sections[0].units[1].recycledItemIds).toEqual(
      d.plan.sections[0].units[1].recycledItems,
    );
    // --check: up to date.
    expect((await d.generate({ check: true })).errors).toEqual([]);
    // Review nodes, section review nodes and the jump-ahead test (T272).
    expect(course.sections[0].units[0]).toMatchObject({
      keyPhraseIds: ['li.u1.0'],
      reviewLessonId: 'u1.review',
      lessons: ['u1.l1', 'u1.l2', 'u1.l3', 'u1.review'],
    });
    expect(course.sections[0]).toMatchObject({ reviewLessonId: 's1.review' });
    expect(course.sections[0].jumpAheadLessonId).toBeUndefined();
    expect(course.sections[1]).toMatchObject({
      reviewLessonId: 's2.review',
      jumpAheadLessonId: 's2.jump',
    });
    const built = await d.build();
    expect(built.errors).toEqual([]);
    // Planned recycling (T295): every core lesson after the first unit reaches the share, so
    // the build gives no RECYCLE_SHARE warning.
    expect(built.warnings.filter((w) => w.code === 'RECYCLE_SHARE')).toEqual([]);
    expect(built.packs.map((p) => p.lessonId)).toEqual(ALL_PACKS);
    // Every pack verifies and plays to the end with speaking off (pools here play whole; the
    // device's selection is T273's).
    for (const pack of built.packs) {
      const files = readPackDir(pack.dir);
      const text = (p: string) => new TextDecoder().decode(files.get(p)!);
      const v = verifyPack(
        JSON.parse(text('manifest.json')),
        text('manifest.sig'),
        files,
        [{ keyId: key.keyId, publicKey: publicKeyFor(secretKey) }],
        new Set(),
      );
      expect(v.ok ? 'ok' : v.error).toBe('ok');
      if (!v.ok) return;
      const total = [...files.values()].reduce((n, b) => n + b.length, 0);
      expect(total).toBeLessThanOrEqual(3 * 1024 * 1024);
      let session = createLessonSession(
        v.value.lesson.lesson,
        v.value.lesson.exercises as Exercise[],
        { speechSource: 'none' },
      );
      for (let i = 0; i < 500 && !session.isComplete(); i++)
        session = session.submit(session.next()!.exerciseId, 'correct');
      expect(session.isComplete()).toBe(true);
    }
  });

  it('refuses an unapproved design, and --check reports stale files', async () => {
    const d = designed();
    const plan = read(path.join(d.courseDir, 'plan.json'));
    plan.sections[0].units[0].canDo = 'Edited, not approved.';
    write(path.join(d.courseDir, 'plan.json'), plan);
    const g = await d.generate();
    expect(g.errors).toContainEqual(
      expect.objectContaining({ code: 'DESIGN_NOT_APPROVED', sectionId: 's1' }),
    );
    expect(
      read(path.join(d.courseDir, 'course.json')).sections.map((s: Json) => s.sectionId),
    ).toEqual(['s2']);
  });

  it('editing the second section leaves the first buildable, and the second builds from its approved version', async () => {
    const d = designed();
    expect((await d.generate()).errors).toEqual([]);
    const before = read(path.join(d.courseDir, 'exercises.json'));
    const plan = read(path.join(d.courseDir, 'plan.json'));
    plan.sections[1].units[0].scenario = 'Being edited.';
    write(path.join(d.courseDir, 'plan.json'), plan);
    const g = await d.generate();
    expect(g.errors).toEqual([]);
    expect(read(path.join(d.courseDir, 'exercises.json'))).toEqual(before);
    const built = await d.build();
    expect(built.errors).toEqual([]);
    expect(built.packs).toHaveLength(ALL_PACKS.length);
  });

  it('withdrawing a source holds only its unit; the build keeps a released unit and fails an unreleased one', async () => {
    const d = designed();
    expect((await d.generate()).errors).toEqual([]);
    const first = await d.build();
    expect(first.errors).toEqual([]);
    const items = read<Json[]>(path.join(d.courseDir, 'items.json'));
    items.find((i) => i.itemId === 'zz.u3.0')!.withdrawn = true;
    write(path.join(d.courseDir, 'items.json'), items);
    const g = await d.generate();
    expect(g.ok).toBe(false);
    expect(g.data).toEqual({ held: ['u3'] });
    expect(g.errors).toContainEqual(expect.objectContaining({ code: 'UNIT_HELD', unitId: 'u3' }));
    // Released before: the build warns and keeps u3's packs as they are.
    const held = await d.build();
    expect(held.errors).toEqual([]);
    expect(held.warnings).toContainEqual(
      expect.objectContaining({ code: 'UNIT_HELD', unitId: 'u3' }),
    );
    // u3's section review node is held with it; the jump-ahead test into s2 is over u1 and u2.
    expect(held.packs.map((p) => p.lessonId)).toEqual(
      ALL_PACKS.filter((l) => !l.startsWith('u3.') && l !== 's2.review'),
    );
    // Never released: the build fails.
    write(path.join(d.courseDir, 'pack-versions.json'), { packs: {} });
    expect((await d.build()).errors).toContainEqual(
      expect.objectContaining({ code: 'UNIT_HELD', unitId: 'u3' }),
    );
    // Several full generations and builds: slow on a busy machine.
  }, 30_000);

  it('the build refuses a stale or unapproved-template exercise, and keeps hand-made ones', async () => {
    const d = designed();
    expect((await d.generate()).errors).toEqual([]);
    const exercises = read<Json[]>(path.join(d.courseDir, 'exercises.json'));
    const gen = exercises.find((e) => e.generated)!;
    gen.optionItemIds = [...gen.optionItemIds].reverse();
    write(path.join(d.courseDir, 'exercises.json'), exercises);
    expect((await d.build()).errors).toContainEqual(
      expect.objectContaining({ code: 'GENERATED_STALE' }),
    );
    expect((await d.generate()).errors).toEqual([]);
    write(path.join(d.root, 'templates/templates.json'), { templates: [] });
    expect((await d.build()).errors).toContainEqual(
      expect.objectContaining({ code: 'TEMPLATE_NOT_APPROVED' }),
    );
  });

  it('keeps hand-made exercises when it regenerates', async () => {
    const d = designed();
    expect((await d.generate()).errors).toEqual([]);
    const exercises = read<Json[]>(path.join(d.courseDir, 'exercises.json'));
    const { generated: _g, ...rest } = exercises.find((e) => e.generated)!;
    const handMade: Json = { ...rest, exerciseId: 'hand.made.1' };
    write(path.join(d.courseDir, 'exercises.json'), [...exercises, handMade]);
    expect((await d.generate()).errors).toEqual([]);
    expect(read<Json[]>(path.join(d.courseDir, 'exercises.json'))).toContainEqual(handMade);
  });

  it('passes audio: false for a language with no text-to-speech provider', () => {
    const d = designed();
    const audio = () => {
      const input = loadGenerationInput(d.courseDir, d.root, d.spineFile);
      return 'ok' in input ? input : input.audio;
    };
    expect(audio()).toBe(true);
    write(path.join(d.root, 'languages/zz-synthetic/tts.json'), {
      languageCode: 'zz-synthetic',
      provider: 'none',
    });
    expect(audio()).toBe(false);
  });

  it('a prod build refuses a section whose design was never approved', async () => {
    const d = designed();
    expect((await d.generate()).errors).toEqual([]);
    const plan = read(path.join(d.courseDir, 'plan.json'));
    plan.sections[1].approvals = [];
    write(path.join(d.courseDir, 'plan.json'), plan);
    expect((await d.build('prod')).errors).toContainEqual(
      expect.objectContaining({ code: 'DESIGN_NOT_APPROVED', sectionId: 's2' }),
    );
  });
});
