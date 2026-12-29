// Making a unit's lessons from the console (2026-12-29): approved content is brought into the course,
// the unit's goal and scenario (from its approved plan) go through review like any other text, and
// then the lessons are generated. The status says where each of these stands. A designed synthetic
// course over a stateful fake backend; no AI, no network.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { courseGenerateCommand } from '../../src/commands/course-generate.ts';
import { statusCommand } from '../../src/commands/status.ts';
import { templatesCommands } from '../../src/commands/templates.ts';
import { unitTextsCommand } from '../../src/commands/unit-texts.ts';
import type { Command } from '../../src/lib/command.ts';
import { OPERATIONS } from '../../src/console-server/routes.ts';
import type { Row } from '../fixtures/console/build.ts';
import { designed, read, write, type Json } from '../helpers/designed-course.ts';
import { fakeSupabase, maintainerToken, reviewerToken, USERS } from './auth-fixtures.ts';
import { outcomeOf, testApi } from './bridge.ts';
import { contentHandler } from './content-backend.ts';
import { allCommands } from './full-backend.ts';

const COURSE = 'zz-designed';

function setup() {
  const d = designed();
  const items = read<Json[]>(path.join(d.courseDir, 'items.json'));
  const isGoal = (i: Json) => /^en\.(cando|scenario)\./.test(String(i.itemId));
  // The plan's goals and scenarios are not items yet.
  write(
    path.join(d.courseDir, 'items.json'),
    items.filter((i) => !isGoal(i)),
  );
  const rows = items
    .filter((i) => !isGoal(i))
    .map((i) => ({
      item_id: i.itemId,
      version: i.version,
      language_code: i.languageCode,
      kind: i.kind,
      content_type: i.kind,
      text: i.text ?? null,
      media_path: i.mediaPath ?? null,
      sha256: i.sha256 ?? null,
      bytes: i.bytes ?? null,
      approval_status: i.approval.status,
      approval: i.approval,
      provenance: i.provenance,
      withdrawn: false,
    })) as Row[];
  const drafts = mkdtempSync(path.join(tmpdir(), 'soro-lessons-drafts-'));
  const backend = fakeSupabase(USERS, contentHandler(rows));
  const fixed = (c: Command): Command => ({
    ...c,
    run: (v, ctx) =>
      c.run(
        { ...v, content: d.root, ...('spine' in c.options ? { spine: d.spineFile } : {}) },
        ctx,
      ),
  });
  const commands = [
    ...allCommands(backend.fetchFn).filter((c) => c.name !== 'status'),
    statusCommand(backend.fetchFn),
    unitTextsCommand(backend.fetchFn, () => new Date('2026-12-29T12:00:00Z')),
    courseGenerateCommand,
  ].map((c) => ('content' in c.options ? fixed(c) : c));
  const api = testApi({
    fetch: backend.fetchFn,
    commands,
    operations: OPERATIONS,
    roots: { courses: path.dirname(d.courseDir), drafts },
  });
  const post = async (unit = 'u1', token = maintainerToken) =>
    api('POST', `/courses/${COURSE}/units/${unit}/lessons`, token);
  const unit = async (id = 'u1') => {
    const s = outcomeOf(await api('GET', `/courses/${COURSE}/status`, maintainerToken)).data as {
      lessonsBlocked?: string;
      units: Json[];
    };
    return { ...s.units.find((u) => u.unitId === id)!, blocked: s.lessonsBlocked };
  };
  return { d, api, post, unit, rows, drafts };
}

describe('POST /courses/:courseId/units/:unitId/lessons', () => {
  it('first the goal and scenario go to review as one entry; once approved, the lessons are made', async () => {
    const s = setup();
    expect(await s.unit()).toMatchObject({ texts: 'none', lessons: 'none', generated: false });

    expect(outcomeOf(await s.post())).toMatchObject({
      ok: true,
      data: { made: false, textsToReview: 2 },
    });
    expect(await s.unit()).toMatchObject({ texts: 'inReview' });
    // Asked again, nothing is made twice.
    expect(outcomeOf(await s.post())).toMatchObject({ data: { made: false, textsToReview: 2 } });
    expect(s.rows.filter((r) => r.item_id === 'en.cando.u1')).toHaveLength(1);

    const list = outcomeOf(
      await s.api('GET', `/courses/${COURSE}/units/u1/review?pass=text`, maintainerToken),
    ).data as Json[];
    expect(list).toMatchObject([
      {
        kind: 'unitTexts',
        id: 'u1',
        parts: [
          { role: 'goal', text: 'Can do u1.' },
          { role: 'scenario', text: 'Scenario u1.' },
        ],
      },
    ]);

    const decided = await s.api('POST', '/decisions', maintainerToken, {
      courseId: COURSE,
      target: { unitTexts: 'u1' },
      pass: 'text',
      decision: 'approve',
    });
    expect(outcomeOf(decided)).toMatchObject({
      ok: true,
      data: { decided: ['en.cando.u1', 'en.scenario.u1'] },
    });
    expect(await s.unit()).toMatchObject({ texts: 'approved', lessons: 'none' });

    expect(outcomeOf(await s.post())).toMatchObject({ ok: true, data: { made: true } });
    expect(await s.unit()).toMatchObject({ lessons: 'made', generated: true });
  });

  it('says when the lessons are older than the approved content', async () => {
    const s = setup();
    write(path.join(s.d.courseDir, 'items.json'), [
      ...read<Json[]>(path.join(s.d.courseDir, 'items.json')),
    ]);
    await s.d.generate({ unit: 'u1' });
    expect(await s.unit()).toMatchObject({ lessons: 'made' });
    const f = path.join(s.d.courseDir, 'sentences.json');
    const sentences = read<Json[]>(f);
    write(f, sentences.slice(1));
    expect(await s.unit()).toMatchObject({ lessons: 'outOfDate' });
  });

  it('with no template approved, the status says what blocks every lesson', async () => {
    const s = setup();
    expect((await s.unit()).blocked).toBeUndefined();
    writeFileSync(path.join(s.d.root, 'templates/templates.json'), '{"templates":[]}');
    expect((await s.unit()).blocked).toBe('templates');
    const [list, approve] = templatesCommands(() => new Date('2026-12-29T12:00:00Z'));
    const ctx = { repoRoot: '/x', env: {}, homeDir: '/x' };
    await approve!.run({ reviewer: 'rev-zz-01', content: s.d.root }, ctx);
    expect((await s.unit()).blocked).toBeUndefined();
    const listed = (await list!.run({ content: s.d.root }, ctx)).data as Json[];
    expect(listed.every((t) => t.approved)).toBe(true);
    // Approving again changes nothing.
    expect(await approve!.run({ reviewer: 'rev-zz-01', content: s.d.root }, ctx)).toMatchObject({
      data: { approved: [] },
    });
  });

  it('only the maintainer may, and a unit without its sources is refused with what is missing', async () => {
    const s = setup();
    expect((await s.post('u1', reviewerToken)).status).toBe(403);
    mkdirSync(path.join(s.drafts, COURSE), { recursive: true });
    await s.post('u2');
    for (const r of s.rows)
      if (/^en\.(cando|scenario)\.u2$/.test(r.item_id)) r.approval_status = 'approved';
    const f = path.join(s.d.courseDir, 'learning-items.json');
    write(
      f,
      read<Json[]>(f).filter((l) => l.unitId !== 'u2'),
    );
    const refused = outcomeOf(await s.post('u2'));
    expect(refused.ok).toBe(false);
    expect(refused.errors.every((e) => e.unitId === 'u2')).toBe(true);
    expect(refused.errors.map((e) => e.code)).toContain('NOT_ENOUGH_SOURCES');
  });
});
