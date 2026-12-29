// `soro doctor` (added 2026-12-29; contracts/tools-cli-additions.md): a read-only look at whether the
// private content repository, the drafts, the backend, the language bundles and the running console
// agree with each other. Every problem is said in plain words, with a command that fixes it safely
// where there is one. It changes nothing: what `soro content pull` and the record upgrades would do
// is asked of them with --dry-run.
//
// Levels: `fault` (the system is wrong; something will not work), `attention` (something is waiting
// for someone) and `note` (worth knowing, nothing to do). Exits non-zero only for a fault.
import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { connect } from 'node:net';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  checkSentenceTiles,
  contentItemSchema,
  integrityFaults,
  learningItemSchema,
  sentencesFileSchema,
  TTS_NO_PROVIDER,
  ttsVoicesOf,
  type ContentItem,
  type LearningItem,
  type Sentence,
} from '@soro/content-schema';
import { joinWords } from '@soro/engine';
import { newestSource } from '../console-server/code-age.ts';
import { getAll, post, type FetchFn } from '../lib/backend.ts';
import { formatBundleError, loadBundle, type LoadedBundle } from '../lib/bundle.ts';
import { failed, type Command, type Context, type Values } from '../lib/command.ts';
import { contentRepoState } from '../lib/content-repo.ts';
import { readDraftRuns, supersededItemIds } from '../lib/draft-records.ts';
import { contentRoot, coursesRoot, draftsRoot } from '../lib/paths.ts';
import { migrateRecords } from '../lib/record-migrations.ts';
import { mediaCheck } from '../validators/clip.ts';
import { contentPullCommand } from './content-pull.ts';
import { readTemplates, unapprovedTemplates } from './templates.ts';

export type DoctorLevel = 'fault' | 'attention' | 'note';
export type DoctorProblem = {
  code: string;
  level: DoctorLevel;
  message: string;
  /** How many records or files it is about. */
  count: number;
  /** The first few of them. */
  examples: string[];
  /** A command that fixes it, safe to run as it is. */
  fix?: string;
  courseId?: string;
  languageCode?: string;
};
type DoctorMore = { fix?: string; courseId?: string; languageCode?: string };
export type DoctorReport = {
  at: string;
  healthy: boolean;
  counts: Record<DoctorLevel, number>;
  problems: DoctorProblem[];
  /** What was looked at, so an empty list of problems means something. */
  checked: Record<string, number | string>;
};

type Check = { checkId: string; verdict: string; kind?: string };
type Row = {
  item_id: string;
  version: number;
  language_code: string;
  kind: string;
  sha256: string | null;
  approval_status: string;
  withdrawn: boolean;
  approval: { validation?: { checks: Check[] } };
};

const EXAMPLES = 5;
const LEVELS: DoctorLevel[] = ['fault', 'attention', 'note'];
const uniq = (xs: string[]) => [...new Set(xs)];

export type DoctorDeps = {
  fetch: FetchFn;
  now: () => Date;
  /** When the program listening on the console's port started; undefined when none is. */
  consoleStarted: (port: number) => Promise<Date | 'unknown' | undefined>;
};

const exec = promisify(execFile);

/** Only looks: it connects to the port and asks the system which process listens there. */
async function consoleStarted(port: number): Promise<Date | 'unknown' | undefined> {
  const listening = await new Promise<boolean>((resolve) => {
    const s = connect({ host: '127.0.0.1', port });
    s.setTimeout(1000);
    s.once('connect', () => (s.destroy(), resolve(true)));
    for (const e of ['error', 'timeout']) s.once(e, () => (s.destroy(), resolve(false)));
  });
  if (!listening) return undefined;
  try {
    const { stdout: pid } = await exec('lsof', ['-ti', `tcp:${port}`, '-sTCP:LISTEN']);
    const { stdout } = await exec('/bin/ps', ['-o', 'lstart=', '-p', pid.trim().split('\n')[0]!], {
      env: { ...process.env, LC_ALL: 'C' },
    });
    const at = new Date(stdout.trim());
    return Number.isNaN(at.getTime()) ? 'unknown' : at;
  } catch {
    return 'unknown';
  }
}

export const defaultDoctorDeps = (): DoctorDeps => ({
  fetch: (u, i) => fetch(u, i),
  now: () => new Date(),
  consoleStarted,
});

/** Commands that never ask the backend anything, so they need no session. */
const NO_SESSION = ['soro content migrate', 'soro content save', 'soro templates'];

/** A fix as it is really run. Most commands need the maintainer's own session, which on a local
 * backend `scripts/local-admin.mjs` gives them. */
export function asRun(fix: string, ctx: { env: Record<string, string | undefined> }): string {
  if (!fix.startsWith('soro ') || NO_SESSION.some((c) => fix.startsWith(c))) return fix;
  const url = ctx.env.SORO_BACKEND_URL ?? '';
  return /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)
    ? `node scripts/local-admin.mjs --email <your email> ${fix.slice('soro '.length)}`
    : fix;
}

const json = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));
const readable = (file: string) => {
  try {
    json(file);
    return true;
  } catch {
    return false;
  }
};

export function doctorCommand(deps: DoctorDeps = defaultDoctorDeps()): Command {
  return {
    name: 'doctor',
    summary:
      'Check that the content repository, drafts, backend, language bundles and running console agree. Read-only; says what is wrong and how to fix it.',
    usage:
      'soro doctor [--port <console port>] [--courses <dir>] [--drafts <dir>] [--content <dir>]',
    options: {
      port: { type: 'string' },
      courses: { type: 'string' },
      drafts: { type: 'string' },
      content: { type: 'string' },
    },
    async run(values, ctx) {
      const courses = coursesRoot(values, ctx);
      const drafts = draftsRoot(values, ctx);
      if (!courses) return failed('COURSES_ROOT_REQUIRED', 'give --courses or SORO_COURSES_ROOT');
      if (!drafts.ok) return failed(drafts.code, drafts.message);
      const problems: DoctorProblem[] = [];
      const checked: DoctorReport['checked'] = {};
      const report = (
        level: DoctorLevel,
        code: string,
        found: string[],
        message: (n: number) => string,
        more: DoctorMore = {},
      ) => {
        if (!found.length) return;
        const said = message(found.length);
        // One problem of the whole system, met once per language, is said once.
        const same = problems.find((p) => p.code === code && p.message === said);
        if (same && !more.courseId && !more.languageCode) {
          same.count += found.length;
          same.examples = uniq([...same.examples, ...found]).slice(0, EXAMPLES);
          return;
        }
        problems.push({
          code,
          level,
          message: said,
          count: found.length,
          examples: found.slice(0, EXAMPLES),
          ...more,
          ...(more.fix ? { fix: asRun(more.fix, ctx) } : {}),
        });
      };
      const n = (count: number, one: string, many = `${one}s`) =>
        `${count} ${count === 1 ? one : many}`;

      await checkRepository([courses, drafts.dir], report, checked, n);
      const upgrades = migrateRecords(
        { courses, drafts: drafts.dir },
        { now: deps.now(), dryRun: true },
      );
      report(
        'attention',
        'RECORD_OLD_FORMAT',
        upgrades.map((u) => `${u.file}: ${u.what}`),
        (c) => `${n(c, 'file')} hold records in an older format. They are upgraded by themselves.`,
        { fix: 'soro content migrate' },
      );

      const courseIds = existsSync(courses)
        ? readdirSync(courses, { withFileTypes: true })
            .filter((d) => d.isDirectory() && existsSync(path.join(courses, d.name, 'course.json')))
            .map((d) => d.name)
        : [];
      checked.courses = courseIds.length;
      if (!courseIds.length) {
        report('fault', 'NO_COURSES', [courses], () => `No course was found in ${courses}.`);
      }
      const templates = readTemplates(contentRoot(values, ctx));
      report(
        'attention',
        'TEMPLATES_NOT_APPROVED',
        !templates
          ? ['templates.json']
          : templates.templates.length
            ? []
            : unapprovedTemplates(templates),
        () =>
          'No kind of exercise is approved yet, so no unit’s lessons can be made. Approving them is the maintainer’s decision.',
        { fix: 'soro templates approve --reviewer <your reviewer ID>' },
      );
      const byLanguage = new Map<string, { bundle: LoadedBundle; rows: Row[] }>();
      const course = new Map<string, { targetLanguage: string; baseLanguage: string }>();
      for (const id of courseIds) {
        course.set(id, json(path.join(courses, id, 'course.json')) as never);
      }
      const languages = uniq(
        [...course.values()].flatMap((c) => [c.targetLanguage, c.baseLanguage]),
      );
      for (const lang of languages) {
        const bundle = loadBundle(contentRoot(values, ctx), lang);
        if (!bundle.ok) {
          report(
            'fault',
            'BUNDLE_INVALID',
            bundle.error.map(formatBundleError),
            () => `The language files of ${lang} are not valid.`,
            { languageCode: lang },
          );
          continue;
        }
        const enc = encodeURIComponent(lang);
        const rows = await getAll(
          deps.fetch,
          ctx,
          `/rest/v1/content_items?select=item_id,version,language_code,kind,sha256,approval_status,withdrawn,approval&language_code=eq.${enc}&order=item_id,version`,
        );
        if (!rows.ok) return rows.outcome;
        byLanguage.set(lang, { bundle: bundle.value, rows: rows.data as Row[] });
        const outcome = await checkLanguage(
          deps,
          ctx,
          lang,
          bundle.value,
          rows.data as Row[],
          report,
          n,
        );
        if (outcome) return outcome;
      }
      checked.languages = languages.join(', ');
      checked.items = [...byLanguage.values()].reduce((s, l) => s + l.rows.length, 0);

      for (const [courseId, c] of course) {
        const target = byLanguage.get(c.targetLanguage);
        const base = byLanguage.get(c.baseLanguage);
        if (!target || !base) continue;
        const outcome = await checkCourse({
          deps,
          ctx,
          values,
          courseId,
          courseDir: path.join(courses, courseId),
          runsDir: path.join(drafts.dir, courseId),
          target,
          base,
          report,
          checked,
          n,
        });
        if (outcome) return outcome;
      }

      const port = typeof values.port === 'string' ? Number(values.port) : 4317;
      const started = await deps.consoleStarted(port);
      checked.console =
        started === undefined
          ? 'not running'
          : started === 'unknown'
            ? 'running'
            : `running since ${started.toISOString()}`;
      if (started instanceof Date && newestSource(ctx.repoRoot) > started.getTime()) {
        report(
          'attention',
          'CONSOLE_OUTDATED',
          [`port ${port}`],
          () =>
            'The running console started before Soro was last changed. Stop it and start it again.',
        );
      }

      problems.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));
      const counts = { fault: 0, attention: 0, note: 0 };
      for (const p of problems) counts[p.level]++;
      const data: DoctorReport = {
        at: deps.now().toISOString(),
        healthy: counts.fault === 0,
        counts,
        problems,
        checked,
      };
      return {
        ok: counts.fault === 0,
        data,
        errors: problems
          .filter((p) => p.level === 'fault')
          .map((p) => ({ code: p.code, message: p.message })),
        warnings: [],
      };
    },
  };
}

type Report = (
  level: DoctorLevel,
  code: string,
  found: string[],
  message: (n: number) => string,
  more?: DoctorMore,
) => void;
type Count = (count: number, one: string, many?: string) => string;

async function checkRepository(
  dirs: string[],
  report: Report,
  checked: DoctorReport['checked'],
  n: Count,
) {
  const repo = await contentRepoState(dirs);
  if (!repo) {
    report(
      'attention',
      'REPO_NOT_FOUND',
      dirs,
      () => 'The content folders are not in a git repository, so nothing keeps a copy of them.',
    );
    return;
  }
  checked.contentBranch = repo.branch ?? '(none)';
  const onMain = !repo.branch || repo.branch === 'main' || repo.branch === 'master';
  if (onMain) {
    report(
      'fault',
      'REPO_ON_MAIN',
      [repo.branch ?? 'no branch'],
      () =>
        'The content repository is not on a working branch, so approvals cannot be saved in it. Switch it to its feature branch.',
    );
  }
  const fix = onMain ? {} : { fix: 'soro content save' };
  report(
    'attention',
    'REPO_UNSAVED',
    repo.changed,
    (c) => `${n(c, 'content file')} changed and not saved (committed) in the content repository.`,
    fix,
  );
  if (repo.ahead) {
    report(
      'attention',
      'REPO_UNPUSHED',
      Array.from({ length: repo.ahead }, () => repo.branch!),
      (c) =>
        `${n(c, 'saved change')} of the content repository not pushed yet: only on this computer.`,
      fix,
    );
  }
}

async function checkLanguage(
  deps: DoctorDeps,
  ctx: Context,
  lang: string,
  bundle: LoadedBundle,
  rows: Row[],
  report: Report,
  n: Count,
) {
  const enc = encodeURIComponent(lang);
  const at = { languageCode: lang };
  // The policy in force on the server against the bundle's.
  const state = await post(deps.fetch, ctx, '/rest/v1/rpc/content_policy_state', {
    language_code: lang,
  });
  if (!state.ok) return state.outcome;
  const inForce = new Map(
    (
      state.data as {
        content_type: string;
        declared_version: number;
        declared_mode: string;
        effective_mode: string;
      }[]
    ).map((s) => [s.content_type, s]),
  );
  const policy = bundle.approvalPolicy;
  report(
    'fault',
    'POLICY_NOT_PUBLISHED',
    Object.entries(policy.contentTypes)
      .filter(([type, e]) => {
        const s = inForce.get(type);
        return !s || s.declared_version !== policy.version || s.declared_mode !== e.mode;
      })
      .map(([type]) => `${lang} ${type}`),
    () =>
      `The approval rules for ${lang} on the server are missing or older than the language's own, so decisions are refused.`,
    { ...at, fix: `soro policy publish --language ${lang}` },
  );
  report(
    'attention',
    'POLICY_REVERTED',
    [...inForce.values()]
      .filter((s) => s.effective_mode !== s.declared_mode)
      .map((s) => `${lang} ${s.content_type}`),
    () => `Automatic approval was switched off for ${lang} because the checks and you disagreed.`,
    { ...at, fix: `soro policy sync --language ${lang}` },
  );

  const open = await getAll(
    deps.fetch,
    ctx,
    `/rest/v1/content_item_faults?select=item_id,version,checks&resolved_at=is.null&language_code=eq.${enc}&order=id`,
  );
  if (!open.ok) {
    report(
      'fault',
      'BACKEND_BEHIND',
      [lang],
      () =>
        'The database is older than this version of Soro: its last migrations were not applied.',
      { fix: '(in backend/) supabase migration up' },
    );
    return undefined;
  }
  const faults = open.data as { item_id: string; version: number; checks: Check[] }[];
  const key = (r: { item_id: string; version: number }) => `${r.item_id}@${r.version}`;
  const status = new Map(rows.map((r) => [key(r), r.approval_status]));
  const waiting = faults.filter((f) => status.get(key(f)) !== 'drafted');
  const named = (f: (typeof faults)[number]) =>
    `${f.item_id} v${f.version}: ${f.checks.map((c) => c.checkId).join(', ')}`;
  const heldBack = (c: number) =>
    `${n(c, 'item')} held back by a fault in the system, not by the content. Fix the cause, then check again.`;
  report(
    'fault',
    'ITEMS_HELD_BACK',
    faults.filter((f) => !waiting.includes(f)).map(named),
    heldBack,
    {
      ...at,
      fix: `soro check --language ${lang}`,
    },
  );
  report('fault', 'REVIEW_HELD_BACK', waiting.map(named), heldBack, {
    ...at,
    fix: `soro check --language ${lang} --recheck`,
  });
  const reported = new Set(faults.map(key));
  report(
    'fault',
    'FAULT_NOT_REPORTED',
    rows
      .filter(
        (r) =>
          ['auto_checked', 'in_review'].includes(r.approval_status) &&
          !reported.has(key(r)) &&
          integrityFaults(r.approval.validation?.checks ?? []).length,
      )
      .map((r) => `${r.item_id} v${r.version}`),
    (c) => `${n(c, 'item')} in review with a system fault in the recorded checks.`,
    { ...at, fix: `soro check --language ${lang} --recheck` },
  );

  // Decisions a fault distorted, not yet left out of the agreement figures by a note.
  const decided = await getAll(
    deps.fetch,
    ctx,
    `/rest/v1/content_review_events?select=id,item_id,validation,content_items!inner(language_code)&content_items.language_code=eq.${enc}&agreed=not.is.null&order=id`,
  );
  if (!decided.ok) return decided.outcome;
  const notes = await getAll(
    deps.fetch,
    ctx,
    `/rest/v1/content_event_annotations?select=event_id&language_code=eq.${enc}&order=event_id`,
  );
  if (!notes.ok) return notes.outcome;
  const noted = new Set((notes.data as { event_id: number }[]).map((x) => x.event_id));
  report(
    'attention',
    'DECISIONS_DISTORTED',
    (decided.data as { id: number; item_id: string; validation: { checks: Check[] } | null }[])
      .filter((e) => !noted.has(e.id) && integrityFaults(e.validation?.checks ?? []).length)
      .map((e) => e.item_id),
    (c) =>
      `${n(c, 'decision')} made while a system fault distorted the checks. Agreement figures leave them out already; a note would say why.`,
    { ...at, fix: `soro faults annotate --language ${lang} --reason "<what went wrong>"` },
  );
  return undefined;
}

async function checkCourse(p: {
  deps: DoctorDeps;
  ctx: Context;
  values: Values;
  courseId: string;
  courseDir: string;
  runsDir: string;
  target: { bundle: LoadedBundle; rows: Row[] };
  base: { bundle: LoadedBundle; rows: Row[] };
  report: Report;
  checked: DoctorReport['checked'];
  n: Count;
}) {
  const { courseId, courseDir, runsDir, report, checked, n } = p;
  const at = { courseId };
  const rows = [...p.target.rows, ...p.base.rows];
  const latest = new Map<string, Row>();
  for (const r of rows) {
    if ((latest.get(r.item_id)?.version ?? 0) < r.version) latest.set(r.item_id, r);
  }

  // The course's files.
  const files = ['items.json', 'learning-items.json', 'sentences.json', 'plan.json'].filter((f) =>
    existsSync(path.join(courseDir, f)),
  );
  const runFiles = existsSync(runsDir)
    ? readdirSync(runsDir).filter((f) => f.endsWith('.json'))
    : [];
  const broken = [
    ...files.map((f) => path.join(courseDir, f)),
    ...runFiles.map((f) => path.join(runsDir, f)),
  ].filter((f) => !readable(f));
  report(
    'fault',
    'FILE_UNREADABLE',
    broken.map((f) => path.basename(f)),
    (c) => `${n(c, 'content file')} cannot be read. Restore from the content repository's history.`,
    at,
  );
  if (broken.length) return undefined;
  const list = <T>(f: string) => (files.includes(f) ? (json(path.join(courseDir, f)) as T[]) : []);
  const items = list<ContentItem>('items.json');
  const learningItems = list<LearningItem>('learning-items.json');
  const sentences = list<Sentence>('sentences.json');
  const invalid = (where: string, id: string, r: { success: boolean }) =>
    r.success ? [] : [`${where} ${id}`];
  const runs = runFiles.map(
    (f) =>
      ({ file: f, ...(json(path.join(runsDir, f)) as object) }) as {
        file: string;
        runId?: string;
        supersededBy?: string;
        items?: ContentItem[];
      },
  );
  const current = runs.filter((r) => !r.supersededBy);
  checked[`${courseId} runs`] = runs.length;
  report(
    'fault',
    'RECORD_INVALID',
    [
      ...items.flatMap((i) => invalid('items.json', i.itemId, contentItemSchema.safeParse(i))),
      ...learningItems.flatMap((l) =>
        invalid('learning-items.json', l.learningItemId, learningItemSchema.safeParse(l)),
      ),
      ...invalid('sentences.json', '', sentencesFileSchema.safeParse(sentences)),
      ...current.flatMap((r) =>
        (r.items ?? []).flatMap((i) => invalid(r.file, i.itemId, contentItemSchema.safeParse(i))),
      ),
    ],
    (c) => `${n(c, 'stored record')} not in the format Soro expects, even after the upgrades.`,
    at,
  );
  const known = new Set(runs.map((r) => r.runId));
  report(
    'fault',
    'RUN_REPLACED_BY_UNKNOWN',
    runs.filter((r) => r.supersededBy && !known.has(r.supersededBy)).map((r) => r.file),
    (c) => `${n(c, 'draft run')} marked as replaced by a run that does not exist.`,
    at,
  );

  // Clips against their files and records.
  const files_ = (dir: string, i: ContentItem) => {
    const f = path.resolve(dir, i.mediaPath ?? '');
    return f.startsWith(dir + path.sep) && existsSync(f) ? readFileSync(f) : undefined;
  };
  const replaced = supersededItemIds(runsDir);
  const clips = [
    ...items.map((i) => ({ i, dir: courseDir, where: 'course' })),
    ...current.flatMap((r) =>
      (r.items ?? []).map((i) => ({ i, dir: path.resolve(runsDir), where: r.file })),
    ),
  ].filter(({ i }) => i.kind !== 'text');
  checked[`${courseId} clips`] = clips.length;
  report(
    'fault',
    'CLIP_FILE_WRONG',
    clips.flatMap(({ i, dir, where }) =>
      mediaCheck(i, files_(dir, i)).verdict === 'pass' ? [] : [`${where}: ${i.itemId}`],
    ),
    (c) => `${n(c, 'clip')} whose file is missing or is not the one recorded.`,
    at,
  );
  const rowOf = new Map(rows.map((r) => [`${r.item_id}@${r.version}`, r]));
  report(
    'fault',
    'CLIP_RECORD_DIFFERS',
    clips
      .filter(({ i }) => {
        const row = rowOf.get(`${i.itemId}@${i.version}`);
        return row && row.sha256 !== i.sha256;
      })
      .map(({ i }) => i.itemId),
    (c) => `${n(c, 'clip')} recorded differently in the database and in the content files.`,
    at,
  );
  const tts = p.target.bundle.tts;
  const voices = new Set(
    tts.provider === TTS_NO_PROVIDER ? [] : ttsVoicesOf(tts).map((v) => v.key),
  );
  report(
    'note',
    'VOICE_NOT_LISTED',
    uniq(
      clips.flatMap(({ i }) =>
        i.provenance.origin === 'aiSynthesized' &&
        i.provenance.voiceKey &&
        !voices.has(i.provenance.voiceKey)
          ? [i.itemId]
          : [],
      ),
    ),
    (c) => `${n(c, 'clip')} spoken by a voice the language no longer lists.`,
    at,
  );

  // Saved runs that never got all the way into review.
  const pending = current.flatMap((r) =>
    (r.items ?? [])
      .filter((i) => !replaced.has(i.itemId))
      .map((i) => ({ r, i, has: latest.get(i.itemId) })),
  );
  for (const r of current) {
    const missing = pending
      .filter((x) => x.r === r && (!x.has || x.has.version < x.i.version))
      .map((x) => x.i.itemId);
    report(
      'attention',
      'RUN_NOT_SUBMITTED',
      missing,
      (c) => `${n(c, 'item')} of a saved run never reached the database. Nothing is paid again.`,
      { ...at, fix: `soro draft submit --course ${courseId} --run ${r.runId}` },
    );
  }
  report(
    'attention',
    'RUN_NOT_IN_REVIEW',
    uniq(
      pending
        .filter(
          ({ i, has }) =>
            has?.version === i.version && ['drafted', 'auto_checked'].includes(has.approval_status),
        )
        .map(({ i }) => i.itemId),
    ),
    (c) =>
      `${n(c, 'drafted item')} saved but not in review yet. "Put in review" on the unit's draft page does it, free.`,
    at,
  );
  report(
    'note',
    'REPLACED_ITEMS_HIDDEN',
    [...replaced].filter((id) =>
      ['drafted', 'auto_checked', 'in_review'].includes(latest.get(id)?.approval_status ?? ''),
    ),
    (c) => `${n(c, 'item')} of replaced draft runs, hidden from review. Nothing to do.`,
    at,
  );

  // Approvals against the course: what a pull would bring in, asked of the pull itself.
  const pull = await contentPullCommand(p.deps.fetch).run(
    { ...p.values, course: courseId, 'dry-run': true },
    p.ctx,
  );
  if (!pull.ok) return pull;
  const d = pull.data as {
    added: number;
    updated: number;
    records: { learningItems: number; sentences: number; replaced: number } | null;
    clips: { added: number; updated: number; linked: number };
    changed: string[];
  };
  const kinds = (
    [
      [d.added + d.updated, 'text', 'texts'],
      [d.clips.added + d.clips.updated, 'clip', 'clips'],
      [d.records?.learningItems ?? 0, 'word or phrase', 'words or phrases'],
      [d.records?.sentences ?? 0, 'sentence', 'sentences'],
      [d.clips.linked, 'text to link to its clip', 'texts to link to their clips'],
    ] as const
  ).filter(([count]) => count > 0);
  if (kinds.length) {
    report(
      'attention',
      'COURSE_BEHIND',
      d.changed.length ? d.changed : [courseId],
      () =>
        `Approved but not in the course yet: ${kinds.map(([c, one, many]) => n(c, one, many)).join(', ')}.`,
      { ...at, fix: `soro content pull --course ${courseId}` },
    );
  }
  const FAULTY = new Set([
    'SCHEMA_INVALID',
    'APPROVAL_INVALID',
    'MEDIA_NOT_FOUND',
    'MEDIA_HASH_MISMATCH',
    'SENTENCE_CHECK_FAILED',
    'RECORD_NOT_IN_PLAN',
  ]);
  report(
    'fault',
    'APPROVED_LEFT_OUT',
    pull.warnings
      .filter((w) => FAULTY.has(w.code))
      .map(
        (w) =>
          `${w.itemId ?? w.learningItemId ?? (w as { sentenceId?: string }).sentenceId ?? ''}: ${w.code}`,
      ),
    (c) => `${n(c, 'approved record')} cannot go into the course as recorded.`,
    at,
  );
  report(
    'fault',
    'COURSE_ITEM_WITHDRAWN',
    items.filter((i) => latest.get(i.itemId)?.withdrawn && !i.withdrawn).map((i) => i.itemId),
    (c) => `${n(c, 'item')} still in the course though withdrawn.`,
    at,
  );
  report(
    'note',
    'COURSE_ITEM_UNKNOWN',
    items.filter((i) => !latest.has(i.itemId)).map((i) => i.itemId),
    (c) => `${n(c, 'course item')} the database does not have. It may come from another database.`,
    at,
  );

  // Links inside the course.
  const text = new Map(items.map((i) => [i.itemId, i.text]));
  const refs = [
    ...learningItems.flatMap((l) => [
      ...(l.formItemIds ?? []),
      l.meaningItemId,
      ...(l.acceptedMeaningItemIds ?? []),
    ]),
    ...items.flatMap((i) => (i.audioItemId ? [i.audioItemId] : [])),
  ];
  report(
    'fault',
    'COURSE_LINK_BROKEN',
    uniq(refs.filter((id) => !text.has(id))),
    (c) => `${n(c, 'item')} used in the course but not in it.`,
    { ...at, fix: `soro content pull --course ${courseId}` },
  );
  const { profile: target } = p.target.bundle;
  const { profile: base } = p.base.bundle;
  if (target && base) {
    report(
      'fault',
      'SENTENCE_TILES_WRONG',
      sentences
        .filter(
          (s) =>
            checkSentenceTiles(s, { text: (id) => text.get(id), target, base, joinWords }).length,
        )
        .map((s) => s.sentenceId),
      (c) => `${n(c, 'sentence')} whose word tiles do not make the sentence.`,
      at,
    );
  }
  checked[`${courseId} draft records`] = readDraftRuns(runsDir).length;
  return undefined;
}
