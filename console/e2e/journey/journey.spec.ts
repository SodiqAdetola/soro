// A unit's whole journey in the real console (spec 002 FR-045, T128): draft words, review, draft and
// add sentences, review, voice, listen, make the lessons, spot-check, preview, build. The history
// is as messy as Unit 1's was: a draft replaced before review, a run killed half way, a run that
// was paid for but never reached review, approved words drafted again, a cut-off answer, voicing
// killed half way so that some clips are cached, clips with no pause, takes sent back, a clip whose
// file is damaged, and the console restarted between the steps. After each step it checks the
// screen, the files and the backend.
import { copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { COURSE, LANGUAGE, UNIT, World, type Json } from './world.ts';

let world: World;
let link: string;
const origin = () => new URL(link).origin;

test.beforeAll(async () => {
  test.setTimeout(5 * 60_000);
  world = new World();
  // The policy every decision needs, published as docs/dev/review-console.md says.
  for (const l of [LANGUAGE, 'en']) {
    expect((await world.soro('policy', 'publish', '--language', l)).errors).toEqual([]);
  }
  link = await world.start();
});
test.afterAll(async () => world?.stop());

const unitPage = `/c/${COURSE}/u/${UNIT}`;
const draftPage = `/owner${unitPage}/draft`;

test('a unit goes from its plan to built packs, whatever happened on the way', async ({ page }) => {
  const open = (p: string) => page.goto(`${origin()}${p}`);
  /** Opens the console from its printed link, as after a restart. The session is still good. */
  const enter = async () => {
    await page.goto('about:blank');
    await page.goto(link);
    await expect(page.getByTestId('reviewer-id')).toBeVisible();
  };
  const restart = async (how: 'stop' | 'kill' = 'stop') => {
    await world.stop(how);
    link = await world.start();
    await enter();
  };
  /** The unit page says where each step stands, and what the one main button does. */
  const stands = async (steps: Record<string, string>, next?: RegExp) => {
    await open(unitPage);
    for (const [id, state] of Object.entries(steps)) {
      await expect(page.getByTestId(`check-${id}`), id).toHaveAttribute('data-state', state);
    }
    if (next) await expect(page.getByTestId('unit-next')).toHaveText(next);
  };
  const next = () => page.getByTestId('unit-next').click();
  const start = async () => {
    const button = page.getByTestId('start-run');
    await expect(button).toHaveText(/^Spend up to \$\d+\.\d\d and /);
    await button.click();
  };
  const done = page.getByTestId('step-done');
  const entry = page.getByRole('region', {
    name: /^(Learning item|Sentence|Goal and scenario|Clip for) /,
  });
  /** Approves entry after entry until the queue is finished; returns the texts it approved. */
  const approveAll = async (each?: () => Promise<void>) => {
    const seen: string[] = [];
    await expect(entry.or(done)).toBeVisible();
    for (let i = 0; i < 60; i++) {
      if (await done.isVisible()) return seen;
      await each?.();
      const name = (await entry.getAttribute('aria-label'))!;
      seen.push(await entry.innerText());
      // A key pressed while the last decision is being recorded is ignored, so press it again.
      await expect(async () => {
        await page.keyboard.press('a');
        await expect
          .poll(
            async () =>
              (await done.isVisible())
                ? 'done'
                : await entry.getAttribute('aria-label', { timeout: 500 }).catch(() => name),
            { timeout: 800, intervals: [50] },
          )
          .not.toBe(name);
        // The last decision is held for Undo first.
      }).toPass({ timeout: 30_000, intervals: [100] });
    }
    throw new Error('the queue never ended');
  };
  const latest = async (filter: string) => {
    const rows = await world.rows(
      `content_items?select=item_id,version,text,kind,approval_status,language_code,media_path,provenance&${filter}&order=item_id,version`,
    );
    return new Map(rows.map((r) => [r.item_id as string, r]));
  };
  const saved = async () => {
    await expect.poll(() => world.git('status', '--porcelain'), { timeout: 30_000 }).toBe('');
    await expect
      .poll(() => world.git('rev-list', '--count', '@{upstream}..HEAD'), { timeout: 30_000 })
      .toBe('0');
  };
  const runs = () =>
    readdirSync(world.runs)
      .filter((f) => f.endsWith('.json'))
      .map((f) => JSON.parse(readFileSync(path.join(world.runs, f), 'utf8')) as Json);

  await test.step('sign in, and see where the unit is', async () => {
    await page.goto(link);
    const since = Date.now();
    await page.getByLabel('Email address').fill(world.email);
    await page.keyboard.press('Enter');
    await page.getByLabel('Code from the email').fill(await world.code(since));
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('reviewer-id')).toContainText('rev-zz-01');
    await expect(page.getByTestId(`where-${UNIT}`)).toContainText('Not started');
    // The system check knows what will stop the lessons, long before they are due.
    await expect(page.getByTestId('system')).toContainText('soro templates approve');
    await page.getByTestId(`unit-${UNIT}`).getByRole('link').first().click();
    await expect(page.getByTestId('unit-overview')).toBeVisible();
    await stands(
      { items: 'next', sentences: 'notYet', audio: 'notYet', lessons: 'notYet' },
      /^Draft Unit 1’s words and phrases$/,
    );
  });

  await test.step('draft the words, then draft them again before reviewing: the first is replaced', async () => {
    await next();
    await start();
    await expect(done).toContainText('9 waiting for review');
    await restart();
    await stands({ items: 'waiting' }, /^Review Unit 1’s words and phrases$/);
    await open(draftPage);
    await page.getByRole('button', { name: 'Draft words and phrases again' }).click();
    await page.getByRole('button', { name: 'Yes, draft again' }).click();
    // Killed while the provider is still answering: nothing was made, nothing is lost.
    world.control({ text: 'hold' });
    await start();
    await expect(page.getByTestId('job-status')).toContainText('Running');
    await restart('kill');
    expect(runs().filter((r) => r.task === 'draft.item')).toHaveLength(1);
    await stands({ items: 'waiting' });
  });

  await test.step('a run that was paid for but refused by the backend is recovered, free', async () => {
    world.control({ refuse: 'content_submit_drafts' });
    await open(draftPage);
    await page.getByRole('button', { name: 'Draft words and phrases again' }).click();
    await page.getByRole('button', { name: 'Yes, draft again' }).click();
    await start();
    await expect(page.getByTestId('job-status')).toContainText('saved but not in review');
    world.control({});
    await restart();
    const paid = world.spent();
    await open(draftPage);
    await page.getByTestId('queue-saved').click();
    await expect(page.getByTestId('saved-runs')).toContainText('now in your review queue');
    expect(world.spent()).toBe(paid);
    const drafts = runs().filter((r) => r.task === 'draft.item');
    expect(drafts.map((r) => !!r.supersededBy).sort()).toEqual([false, true]);
  });

  await test.step('review the words: only the current draft is asked about', async () => {
    await stands({ items: 'waiting' }, /^Review Unit 1’s words and phrases$/);
    await next();
    await expect(entry).toBeVisible();
    await expect(page.getByTestId('checks')).toBeVisible();
    // The unit's goal, then the first word, are sent back with a reason.
    for (const name of [/^Goal and scenario /, /^Learning item /]) {
      await expect(entry).toHaveAttribute('aria-label', name);
      await expect(async () => {
        await page.keyboard.press('r');
        await expect(page.getByRole('dialog')).toBeVisible({ timeout: 1000 });
      }).toPass();
      await page.getByRole('dialog').getByRole('textbox').fill('not how it is said');
      await page.getByRole('dialog').getByRole('button', { name: 'Request changes' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    const texts = await approveAll();
    expect(texts.join('\n')).toContain('draft 2');
    expect(texts.join('\n')).not.toContain('draft 1');
    // Saved a few seconds after the last decision: all but the word that was sent back.
    await expect.poll(() => world.file('learning-items.json').length).toBe(8);
    await saved();
    const items = await latest(`item_id=like.draft.*`);
    const back = [...items.values()].filter((r) => r.approval_status === 'changes_requested');
    expect(back.map((r) => r.item_id).join()).toMatch(/li\.u1\.0\.form/);
    await stands({ items: 'waiting' });
  });

  await test.step('draft approved words again: they stay until the new ones are approved', async () => {
    await open(draftPage);
    // It says approved work is in question, and starts only once that is ticked.
    await expect(page.getByTestId('approved-draft')).toContainText('already approved');
    await expect(page.getByTestId('start-run')).toBeDisabled();
    await page.getByTestId('approved-draft').getByRole('checkbox').click();
    await start();
    await expect(done).toContainText('waiting for review');
    const before = JSON.stringify(world.file('learning-items.json'));
    expect(world.file('learning-items.json')).toHaveLength(8);
    await restart();
    await stands({ items: 'waiting' });
    expect(JSON.stringify(world.file('learning-items.json'))).toBe(before);
    await open(`${unitPage}/text`);
    const texts = await approveAll();
    expect(texts.join('\n')).toContain('draft 3');
    // The goal that was sent back is asked about again.
    expect(texts.join('\n')).toContain('Greet a neighbour');
    expect(texts.join('\n')).not.toContain('draft 2');
    await expect.poll(() => world.file('learning-items.json').length).toBe(9);
    await expect
      .poll(() => world.file('items.json').filter((i) => i.text?.endsWith('draft 3')).length)
      .toBe(9);
    await saved();
    const items = new Map(world.file('items.json').map((i) => [i.itemId, i]));
    for (const li of world.file('learning-items.json')) {
      expect(items.get(li.meaningItemId)!.text).toContain('draft 3');
    }
    await stands({ items: 'done', sentences: 'next' }, /^Draft Unit 1’s sentences$/);
  });

  await test.step('draft sentences: a cut-off answer is kept, and more are added', async () => {
    world.control({ text: 'cut' });
    await next();
    await start();
    await expect(done).toContainText('waiting for review');
    await open(`${unitPage}/text`);
    const kept = (await approveAll()).length;
    await expect.poll(() => world.file('sentences.json').length).toBe(kept);
    await saved();
    const first = world.file('sentences.json').length;
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(18);
    await restart();
    await stands({ sentences: 'next' });
    await expect(page.getByTestId('check-sentences')).toContainText(
      `${first} approved of about 18: more to draft`,
    );
    await next();
    await expect(page.getByTestId('adds')).toContainText('Nothing is replaced.');
    await start();
    await expect(done).toContainText('waiting for review');
    await open(`${unitPage}/text`);
    await approveAll();
    await expect.poll(() => world.file('sentences.json').length).toBe(18);
    await saved();
    await stands({ sentences: 'done', audio: 'next' }, /^Voice Unit 1$/);
  });

  const forms = () => {
    const items = new Map(world.file('items.json').map((i) => [i.itemId as string, i]));
    return world
      .file('learning-items.json')
      .map((li) => items.get(li.formItemIds[0])!.text as string);
  };

  await test.step('voicing is killed half way: the clips already made are free the next time', async () => {
    const quiet = forms()[6]!;
    world.control({ voiceHoldAfter: 11 });
    await next();
    await start();
    await expect.poll(() => world.state().voiced, { timeout: 60_000 }).toBe(11);
    await restart('kill');
    // One word is said without a pause before it, both times: neither take can be cut.
    world.control({ noPause: { [quiet]: 2 } });
    await stands({ audio: 'next' });
    await next();
    await expect(page.getByTestId('estimate')).toContainText('Already generated, free: 11');
    await start();
    await expect(page.getByTestId('job-status').or(done).first()).toBeVisible();
    await expect(done).toContainText('waiting for you', { timeout: 60_000 });
    const clips = await latest('kind=eq.audio');
    expect(clips.size).toBe(26);
    for (const c of clips.values()) expect(c.approval_status).toBe('in_review');
  });

  await test.step('a damaged clip is a system fault, never a review decision', async () => {
    const clips = await latest('kind=eq.audio');
    const [id, clip] = [...clips.entries()][0]!;
    const run = runs().find((r) => (r.items as Json[]).some((i) => i.itemId === id))!;
    const version = (run.items as Json[]).filter((i) => i.itemId === id).at(-1)!;
    const file = path.join(world.runs, version.mediaPath);
    const good = readFileSync(file);
    writeFileSync(file, good.subarray(0, good.length - 2000));
    const recheck = ['check', '--language', LANGUAGE, '--recheck', '--items', id];
    expect((await world.soro(...recheck)).data.faults).toHaveLength(1);
    await stands({ audio: 'waiting' });
    await expect(page.getByTestId('check-audio')).toContainText('25 clips to listen to');
    await open('/');
    await expect(page.getByTestId('system-summary')).toContainText('fault');
    await open(`${unitPage}/audio`);
    await expect(entry).toBeVisible();
    await expect(page.getByRole('list', { name: 'Clips in review' })).toBeVisible();
    const queued = await page.getByRole('list', { name: 'Clips in review' }).innerText();
    const text = world.file('items.json').find((i) => i.itemId === clip.provenance.sourceItemId)!;
    expect(queued.split('\n')).not.toContain(text.text);
    // Repaired, it comes back to review.
    writeFileSync(file, good);
    expect((await world.soro(...recheck)).data.faults ?? []).toEqual([]);
    await stands({ audio: 'waiting' }, /^Listen to Unit 1’s clips$/);
  });

  await test.step('listen: choose takes, and send one back to be voiced again', async () => {
    await restart();
    await stands({ audio: 'waiting' });
    await next();
    await expect(entry).toBeVisible();
    await expect(entry.getByRole('radio')).toHaveCount(2);
    // The second take of the first clip; the second clip needs a new one.
    await page.keyboard.press('2');
    await page.keyboard.press('Escape');
    const first = await entry.getAttribute('aria-label');
    await page.keyboard.press('a');
    await expect(entry).not.toHaveAttribute('aria-label', first!);
    await page.keyboard.press('r');
    await page.getByRole('dialog').getByRole('textbox').fill('cut off at the end');
    await page.getByRole('dialog').getByRole('button', { name: 'Request a new take' }).click();
    await approveAll();
    await saved();
    await stands({ audio: 'waiting' });
    await expect(page.getByTestId('check-audio')).toContainText('1 clip sent back');
    await open(`${draftPage}?step=redo`);
    await start();
    await expect(done).toContainText('waiting for you', { timeout: 60_000 });
    await open(`${unitPage}/audio`);
    await approveAll();
    const approvedClips = () =>
      new Set(
        world
          .file('items.json')
          .filter((i) => i.kind === 'audio' && i.approval.status === 'approved')
          .map((i) => i.itemId),
      ).size;
    // The run also voiced the word that had no usable take.
    await expect.poll(approvedClips).toBe(27);
    await saved();
    // Every text of the course has its approved clip, with its file.
    const items = new Map(world.file('items.json').map((i) => [i.itemId as string, i]));
    const texts = [
      ...world.file('learning-items.json').flatMap((l) => l.formItemIds as string[]),
      ...world.file('sentences.json').map((s) => s.targetItemId as string),
    ];
    expect(new Set(texts).size).toBe(27);
    for (const t of texts) {
      const clip = items.get(items.get(t)!.audioItemId);
      expect(clip?.approval.status, t).toBe('approved');
      expect(existsSync(path.join(world.course, clip!.mediaPath))).toBe(true);
    }
    await stands({ audio: 'done', lessons: 'next' });
  });

  await test.step('make the lessons, once the maintainer has approved the templates', async () => {
    await expect(page.getByTestId('unit-overview')).toContainText('Lessons can’t be made yet');
    const approved = await world.soro('templates', 'approve', '--reviewer', 'rev-zz-01');
    expect(approved.errors).toEqual([]);
    await stands({ lessons: 'next' }, /^Make Unit 1’s lessons$/);
    await next();
    await expect(page.getByTestId('check-lessons')).toHaveAttribute('data-state', 'done');
    expect(world.file('lessons.json').filter((l) => l.unitId === UNIT).length).toBeGreaterThan(3);
    await saved();
  });

  await test.step('spot-check and preview', async () => {
    await restart();
    await stands({ lessons: 'done', spot: 'next' }, /^Spot-check Unit 1$/);
    await next();
    await page.getByRole('radio', { name: 'Passed' }).click();
    await page.getByRole('button', { name: 'Record the spot check' }).click();
    await expect(done).toContainText('Spot check recorded for Unit 1');
    await saved();
    expect(world.file('spot-checks.json')).toHaveLength(1);
    await stands({ spot: 'done', preview: 'next' }, /^Preview Unit 1 as a learner$/);
    await next();
    await page.getByRole('link', { name: `Lesson ${UNIT}.l1` }).click();
    await expect(page.getByRole('progressbar')).toBeVisible();
    await stands({ preview: 'done' });
  });

  await test.step('try the unit on a phone while the rest of the plan is not started', async () => {
    // The release rule holds: two units of the plan have nothing yet.
    await open(`/owner/c/${COURSE}/release`);
    await page.getByRole('button', { name: 'Build and check' }).click();
    await expect(page.getByRole('alert')).toContainText('nothing can be published');
    expect((await world.soro('course', 'generate', '--course', COURSE, '--check')).ok).toBe(false);
    const out = path.join(world.base, 'phone');
    const args = ['pack', 'test', '--course', COURSE, '--unit', UNIT, '--out', out];
    const built = await world.soro(...args);
    expect(built.errors).toEqual([]);
    expect(built.data.units).toEqual([UNIT]);
    expect(built.data.packs.length).toBe(5);
    // Spot-checked already, so there is nothing to warn about there; and the course is untouched.
    expect(JSON.stringify(built.warnings)).not.toContain('SPOT_CHECK');
    await saved();
    expect(existsSync(path.join(world.course, 'pack-versions.json'))).toBe(false);
    expect((await world.soro('content', 'verify', '--env', 'prod', '--packs', out)).ok).toBe(false);
  });

  await test.step('build the packs, once every unit of the plan is ready', async () => {
    // The maintainer cuts the plan to the unit that is ready, and makes its lessons again: the
    // section's review now has all its units.
    copyFileSync(
      path.join(world.base, 'plan-of-one-unit.json'),
      path.join(world.course, 'plan.json'),
    );
    expect((await world.soro('course', 'generate', '--course', COURSE)).errors).toEqual([]);
    // A synthetic language is never released: the console says so and offers nothing to publish.
    await open(`/owner/c/${COURSE}/release`);
    await page.getByRole('button', { name: 'Build and check' }).click();
    await expect(page.getByRole('alert')).toContainText('nothing can be published');
    await expect(page.getByRole('button', { name: 'Publish' })).toHaveCount(0);
    const out = path.join(world.base, 'packs');
    const built = await world.soro('pack', 'build', '--course', COURSE, '--out', out);
    expect(built.errors).toEqual([]);
    expect(built.data.packs.length).toBeGreaterThan(3);
    const verified = await world.soro('content', 'verify', '--env', 'dev', '--packs', out);
    expect(verified.errors).toEqual([]);
    // Built from the terminal, so the new pack versions are saved from there too.
    expect((await world.soro('content', 'save')).errors).toEqual([]);
    await saved();
  });

  await test.step('nothing disagrees, and no system fault was counted as a disagreement', async () => {
    const doctor = await world.soro('doctor');
    expect(
      doctor.data.problems.filter((p: Json) => p.level === 'fault'),
      JSON.stringify(doctor.data.problems),
    ).toEqual([]);
    // Every decision that disagreed with the checks is one the reviewer made here.
    const events = await world.rows(
      'content_review_events?select=item_id,human_decision,note,agreed,validation&order=id',
    );
    const integrity = new Set(['nfc', 'schema', 'media', 'sentence-tiles']);
    for (const e of events.filter((x) => x.agreed !== null)) {
      const checks = (e.validation?.checks ?? []) as Json[];
      expect(
        checks.filter((c) => integrity.has(c.checkId) && c.verdict !== 'pass'),
        e.item_id,
      ).toEqual([]);
    }
    const report = await world.soro('report', 'agreement', '--language', LANGUAGE);
    expect(report.errors).toEqual([]);
    expect(JSON.stringify(report.data)).not.toContain('"media"');
    await saved();
  });
});
