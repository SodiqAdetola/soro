// T174 (TDD): `soro policy show|set|publish|sync|lint` (contracts/tools-cli.md; contracts/
// language-bundle.md "Publishing and drift detection"; FR-061 to FR-064; constitution Principle
// IV v2.0.0). Backend calls use recorded fixtures (tests/fixtures/backend/), and `lint` runs
// with no network and no credentials.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { main, type Io } from '../src/cli.ts';
import { lintPolicies, policyCommands } from '../src/commands/policy.ts';
import type { FetchFn } from '../src/lib/backend.ts';
import { registryOf } from '../src/validators/registry.ts';
import {
  autoEntry,
  createdEntries,
  defaultParts,
  evidence,
  repoRoot,
  shadowEntry,
  tempContentRoot,
  writeBundle,
} from './helpers/bundle.ts';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const FIXTURES = path.join(path.dirname(new URL(import.meta.url).pathname), 'fixtures/backend');
const recorded = (name: string): unknown =>
  JSON.parse(readFileSync(path.join(FIXTURES, name), 'utf8'));

const env = {
  SORO_BACKEND_URL: 'https://project.example',
  SORO_BACKEND_PUBLISHABLE_KEY: 'sb_publishable_x',
  SORO_ADMIN_ACCESS_TOKEN: 'admin-token',
};
const registry = registryOf({ stub: { testOnly: true }, real: { testOnly: false } });
const NOW = () => new Date('2026-12-01T12:00:00Z');

/** A fake backend: each call is answered from `routes` by function or table name. */
function backend(routes: Record<string, unknown>) {
  const calls: { name: string; method: string; body: unknown; url: string }[] = [];
  const fn: FetchFn = async (url, init) => {
    const name = url.replace(/^.*\/(rpc\/)?/, '').replace(/\?.*$/, '');
    calls.push({
      name,
      method: String(init.method),
      body: init.body ? JSON.parse(String(init.body)) : undefined,
      url,
    });
    if (!(name in routes))
      return new Response(JSON.stringify({ message: 'NOT_FOUND' }), { status: 404 });
    return new Response(JSON.stringify(routes[name]), { status: 200 });
  };
  return { fn, calls };
}

function capture(): Io & { stdout: string[] } {
  const stdout: string[] = [];
  return { stdout, out: (s) => stdout.push(s), err: () => {} };
}

async function run(args: string[], fn: FetchFn, root: string, e: Record<string, string> = env) {
  const io = capture();
  const code = await main(
    [...args, '--content', root, '--json'],
    { repoRoot, env: e, homeDir: '/home' },
    io,
    policyCommands({ fetchFn: fn, registry, now: NOW }),
  );
  return { code, out: JSON.parse(io.stdout[0] ?? '{}') as Json };
}

const bundleFile = (root: string, code: string, f: string) => path.join(root, 'languages', code, f);
const readJson = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const validator = (over: Json = {}) => ({
  id: 'v1',
  adapter: 'real',
  contentTypes: ['text'],
  weight: 1,
  ...over,
});

function setup(parts: Json = {}) {
  const root = tempContentRoot();
  writeBundle(root, 'zz-alpha', { validators: { validators: [validator()] }, ...parts });
  return root;
}

const toAuto = [
  'policy',
  'set',
  '--language',
  'zz-alpha',
  '--type',
  'text',
  '--mode',
  'auto_with_audit',
  '--audit-rate',
  '0.1',
  '--rationale',
  'Shadow evidence met the bar.',
];

describe('soro policy set', () => {
  it('moves to auto_with_audit when the report meets the bar, with the report as evidence', async () => {
    const root = setup();
    const b = backend({
      content_agreement_report: recorded('content_agreement_report.meets-bar.json'),
    });
    const { code, out } = await run(toAuto, b.fn, root);
    expect(out.errors).toEqual([]);
    expect(code).toBe(0);
    const policy = readJson(bundleFile(root, 'zz-alpha', 'approval-policy.json'));
    expect(policy.version).toBe(2);
    expect(policy.contentTypes.text).toMatchObject({
      mode: 'auto_with_audit',
      auditRate: 0.1,
      threshold: 0.9,
    });
    const log = readJson(bundleFile(root, 'zz-alpha', 'policy-changelog.json'));
    expect(log).toHaveLength(4);
    expect(log.at(-1)).toMatchObject({
      at: '2026-12-01T12:00:00Z',
      policyVersion: 2,
      contentType: 'text',
      from: 'shadow',
      to: 'auto_with_audit',
      reason: 'manual',
      rationale: 'Shadow evidence met the bar.',
      evidence: recorded('content_agreement_report.meets-bar.json'),
    });
    // The report was asked for the exact content type and threshold.
    expect(b.calls[0]).toMatchObject({
      name: 'content_agreement_report',
      body: { language_code: 'zz-alpha', content_type: 'text', threshold: 0.9 },
    });
    // A move to auto_with_audit is published only by `policy publish`, after the merge.
    expect(b.calls.map((c) => c.name)).toEqual(['content_agreement_report']);
  });

  it('refuses without a report that meets the bar, and changes nothing', async () => {
    const root = setup();
    const before = readFileSync(bundleFile(root, 'zz-alpha', 'policy-changelog.json'), 'utf8');
    const b = backend({
      content_agreement_report: recorded('content_agreement_report.below-bar.json'),
    });
    const { code, out } = await run(toAuto, b.fn, root);
    expect(code).toBe(1);
    expect(out.errors.map((e: Json) => e.code)).toEqual([
      'SAMPLE_BELOW_BAR',
      'AGREEMENT_BELOW_BAR',
      'FALSE_APPROVE_ABOVE_BAR',
    ]);
    expect(readFileSync(bundleFile(root, 'zz-alpha', 'policy-changelog.json'), 'utf8')).toBe(
      before,
    );
  });

  it('refuses when the backend gives no report', async () => {
    const root = setup();
    const { code, out } = await run(toAuto, backend({}).fn, root);
    expect(code).toBe(1);
    expect(out.errors.map((e: Json) => e.code)).toEqual(['NOT_FOUND']);
  });

  it.each([
    ['the kind has no validators', { validators: { validators: [] } }, 'NO_VALIDATORS'],
    [
      'a validator is testOnly',
      { validators: { validators: [validator({ adapter: 'stub' })] } },
      'TEST_ONLY_VALIDATOR',
    ],
    [
      'a resource is not cleared',
      {
        validators: { validators: [validator({ resources: ['res'] })] },
        resources: {
          resources: [
            {
              id: 'res',
              kind: 'tool',
              name: 'r',
              source: 's',
              licence: {
                id: 'x',
                commercialUse: 'unknown',
                shareAlike: 'unknown',
                attribution: 'unknown',
              },
              audit: { status: 'pending', auditedAt: null, auditor: null, notes: '' },
              allowedUses: [],
            },
          ],
        },
      },
      'RESOURCE_NOT_CLEARED',
    ],
  ])('refuses when %s', async (_label, parts, reason) => {
    const root = setup(parts);
    const b = backend({
      content_agreement_report: recorded('content_agreement_report.meets-bar.json'),
    });
    const { code, out } = await run(toAuto, b.fn, root);
    expect(code).toBe(1);
    expect(out.errors.map((e: Json) => e.code)).toEqual([reason]);
  });

  it.each(['human', 'shadow'])(
    'a move to %s needs only a rationale, and publishes at once',
    async (mode) => {
      // Start from auto_with_audit, so both moves add oversight.
      const p = defaultParts('zz-alpha');
      const root = setup({
        approvalPolicy: {
          ...p.approvalPolicy,
          version: 2,
          contentTypes: { ...p.approvalPolicy.contentTypes, text: autoEntry() },
        },
        policyChangelog: [
          ...createdEntries(),
          {
            ...createdEntries()[0],
            changeId: 'v2',
            at: '2026-11-29T00:00:00Z',
            policyVersion: 2,
            from: 'shadow',
            to: 'auto_with_audit',
            entry: autoEntry(),
            reason: 'manual',
            evidence: evidence(),
          },
        ],
      });
      const b = backend({ policy_publish: { publishedVersion: 3 } });
      const { code, out } = await run(
        [
          'policy',
          'set',
          '--language',
          'zz-alpha',
          '--type',
          'text',
          '--mode',
          mode,
          '--rationale',
          'Reviewer feedback.',
        ],
        b.fn,
        root,
      );
      expect(out.errors).toEqual([]);
      expect(code).toBe(0);
      expect(b.calls.map((c) => c.name)).toEqual(['policy_publish']);
      expect(b.calls[0]!.body).toMatchObject({ language_code: 'zz-alpha', policy: { version: 3 } });
      const log = readJson(bundleFile(root, 'zz-alpha', 'policy-changelog.json'));
      expect(log.at(-1)).toMatchObject({
        policyVersion: 3,
        from: 'auto_with_audit',
        to: mode,
        evidence: null,
        entry: { mode },
      });
      expect(log.at(-1).entry.auditRate).toBeUndefined();
    },
  );

  it('declares a new finer content type as data', async () => {
    const root = setup();
    const b = backend({ policy_publish: { publishedVersion: 2 } });
    const { code } = await run(
      [
        'policy',
        'set',
        '--language',
        'zz-alpha',
        '--type',
        'text.word',
        '--mode',
        'shadow',
        '--rationale',
        'Track words separately.',
      ],
      b.fn,
      root,
    );
    expect(code).toBe(0);
    const policy = readJson(bundleFile(root, 'zz-alpha', 'approval-policy.json'));
    expect(policy.contentTypes['text.word']).toMatchObject({ mode: 'shadow' });
    expect(readJson(bundleFile(root, 'zz-alpha', 'policy-changelog.json')).at(-1)).toMatchObject({
      contentType: 'text.word',
      from: null,
      to: 'shadow',
    });
  });

  it('is a usage error without a rationale, or with an unknown mode or type', async () => {
    const root = setup();
    const f = backend({}).fn;
    expect(
      (
        await run(
          ['policy', 'set', '--language', 'zz-alpha', '--type', 'text', '--mode', 'human'],
          f,
          root,
        )
      ).code,
    ).toBe(2);
    expect(
      (
        await run(
          [
            'policy',
            'set',
            '--language',
            'zz-alpha',
            '--type',
            'text',
            '--mode',
            'auto',
            '--rationale',
            'x',
          ],
          f,
          root,
        )
      ).code,
    ).toBe(2);
    expect(
      (
        await run(
          [
            'policy',
            'set',
            '--language',
            'zz-alpha',
            '--type',
            'video',
            '--mode',
            'human',
            '--rationale',
            'x',
          ],
          f,
          root,
        )
      ).code,
    ).toBe(2);
  });
});

describe('soro policy publish, sync and show', () => {
  it('publish sends the declared version to policy_publish', async () => {
    const root = setup();
    const b = backend({ policy_publish: recorded('policy_publish.json') });
    const { code } = await run(['policy', 'publish', '--language', 'zz-alpha'], b.fn, root);
    expect(code).toBe(0);
    expect(b.calls).toHaveLength(1);
    expect(b.calls[0]!.body).toMatchObject({
      language_code: 'zz-alpha',
      policy: { policyId: 'zz-alpha.approval', version: 1 },
      changes: createdEntries().map((c) => ({ changeId: c.changeId })),
    });
  });

  it('sync appends backend autoRevert rows by changeId, bumps the version, and is idempotent', async () => {
    const p = defaultParts('zz-alpha');
    const root = setup({
      approvalPolicy: {
        ...p.approvalPolicy,
        version: 2,
        contentTypes: { ...p.approvalPolicy.contentTypes, text: autoEntry() },
      },
      policyChangelog: [
        ...createdEntries(),
        {
          ...createdEntries()[0],
          changeId: 'v2',
          at: '2026-12-01T00:00:00Z',
          policyVersion: 2,
          from: 'shadow',
          to: 'auto_with_audit',
          entry: autoEntry(),
          reason: 'manual',
          evidence: evidence(),
        },
      ],
    });
    const b = backend({
      approval_policy_changes: recorded('approval_policy_changes.autoRevert.json'),
    });
    const first = await run(['policy', 'sync'], b.fn, root);
    expect(first.out.errors).toEqual([]);
    const policy = readJson(bundleFile(root, 'zz-alpha', 'approval-policy.json'));
    expect(policy.version).toBe(3);
    expect(policy.contentTypes.text.mode).toBe('shadow');
    const log = readJson(bundleFile(root, 'zz-alpha', 'policy-changelog.json'));
    expect(log.at(-1)).toMatchObject({
      changeId: '0190b000-0000-7000-8000-00000000a001',
      policyVersion: 3,
      contentType: 'text',
      from: 'auto_with_audit',
      to: 'shadow',
      reason: 'autoRevert',
      at: '2026-12-10T09:30:00Z',
    });
    expect(b.calls[0]!.method).toBe('GET');
    expect(b.calls[0]!.url).toContain('reason=eq.autoRevert');
    // Running it again appends nothing.
    await run(['policy', 'sync'], b.fn, root);
    expect(readJson(bundleFile(root, 'zz-alpha', 'policy-changelog.json'))).toHaveLength(
      log.length,
    );
  });

  it('show gives the declared and effective policy for each content type', async () => {
    const root = setup();
    const b = backend({ content_policy_state: recorded('content_policy_state.json') });
    const { code, out } = await run(['policy', 'show', '--language', 'zz-alpha'], b.fn, root);
    expect(code).toBe(0);
    expect(out.data.languages['zz-alpha'].text).toEqual({
      declaredVersion: 1,
      declaredMode: 'shadow',
      effectiveMode: 'shadow',
      revertedAt: null,
    });
  });

  it('commands that call the backend need the admin session', async () => {
    const { code, out } = await run(
      ['policy', 'publish', '--language', 'zz-alpha'],
      backend({}).fn,
      setup(),
      {},
    );
    expect(code).toBe(2);
    expect(out.errors[0].message).toMatch(/SORO_ADMIN_ACCESS_TOKEN/);
  });
});

describe('soro policy lint (repository only; no network, no credentials)', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', () => {
      throw new Error('policy lint must not use the network');
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const lint = (root: string, base: Record<string, unknown[]> = {}) =>
    lintPolicies({ contentRoot: root, registry, baseChangelog: (code) => base[code] }).map(
      (i) => i.code,
    );

  /** A bundle whose `text` moved to auto_with_audit at v2 with the given evidence. */
  function autoBundle(ev: Json | null = evidence(), parts: Json = {}) {
    const p = defaultParts('zz-alpha');
    const log = [
      ...createdEntries(),
      {
        ...createdEntries()[0],
        changeId: 'v2',
        at: '2026-12-01T00:00:00Z',
        policyVersion: 2,
        from: 'shadow',
        to: 'auto_with_audit',
        entry: autoEntry(),
        reason: 'manual',
        evidence: ev,
      },
    ];
    return setup({
      approvalPolicy: {
        ...p.approvalPolicy,
        version: 2,
        contentTypes: { ...p.approvalPolicy.contentTypes, text: autoEntry() },
      },
      policyChangelog: log,
      ...parts,
    });
  }

  it('passes for valid bundles, and for the committed ones', async () => {
    expect(lint(setup())).toEqual([]);
    expect(lint(autoBundle())).toEqual([]);
    const { code } = await run(
      ['policy', 'lint'],
      backend({}).fn,
      path.join(repoRoot, 'content'),
      {},
    );
    expect(code).toBe(0);
  });

  it('fails on an edited or removed change-log entry, compared with the merge base', () => {
    const root = setup();
    const base = createdEntries();
    expect(lint(root, { 'zz-alpha': base })).toEqual([]);
    expect(lint(root, { 'zz-alpha': base.slice(0, 2) })).toEqual([]); // appended only
    const edited = base.map((c, i) => (i === 0 ? { ...c, rationale: 'rewritten' } : c));
    expect(lint(root, { 'zz-alpha': edited })).toEqual(['CHANGELOG_EDITED']);
    expect(lint(root, { 'zz-alpha': [...base, { ...base[0], changeId: 'gone' }] })).toEqual([
      'CHANGELOG_ENTRY_REMOVED',
    ]);
  });

  it('fails on a version mismatch', () => {
    const p = defaultParts('zz-alpha');
    expect(lint(setup({ approvalPolicy: { ...p.approvalPolicy, version: 5 } }))).toEqual([
      'POLICY_VERSION_MISMATCH',
    ]);
  });

  it.each([
    ['misses the bar', evidence({ agreement: 0.5 }), 'AGREEMENT_BELOW_BAR'],
    ['uses another threshold', evidence({ threshold: 0.8 }), 'THRESHOLD_MISMATCH'],
    ['is too small', evidence({ sampleSize: 10 }), 'SAMPLE_BELOW_BAR'],
  ])('fails on auto_with_audit whose recorded evidence %s', (_l, ev, code) => {
    expect(lint(autoBundle(ev))).toEqual([code]);
  });

  it('fails on auto_with_audit whose evidence predates the last autoRevert', () => {
    const p = defaultParts('zz-alpha');
    const log = [
      ...createdEntries(),
      {
        ...createdEntries()[0],
        changeId: 'v2',
        at: '2026-12-01T00:00:00Z',
        policyVersion: 2,
        from: 'shadow',
        to: 'auto_with_audit',
        entry: autoEntry(),
        reason: 'manual',
        evidence: evidence(),
      },
      {
        ...createdEntries()[0],
        changeId: 'v3',
        at: '2026-12-10T00:00:00Z',
        policyVersion: 3,
        from: 'auto_with_audit',
        to: 'shadow',
        entry: shadowEntry(),
        reason: 'autoRevert',
        actor: 'backend',
      },
      // Re-enabled, citing the old evidence gathered before the reversion.
      {
        ...createdEntries()[0],
        changeId: 'v4',
        at: '2026-12-20T00:00:00Z',
        policyVersion: 4,
        from: 'shadow',
        to: 'auto_with_audit',
        entry: autoEntry(),
        reason: 'manual',
        evidence: evidence(),
      },
    ];
    const root = setup({
      approvalPolicy: {
        ...p.approvalPolicy,
        version: 4,
        contentTypes: { ...p.approvalPolicy.contentTypes, text: autoEntry() },
      },
      policyChangelog: log,
    });
    expect(lint(root)).toEqual(['EVIDENCE_BEFORE_REVERSION']);
  });

  it('fails on a testOnly validator or an uncleared resource under auto_with_audit', () => {
    expect(
      lint(
        autoBundle(evidence(), { validators: { validators: [validator({ adapter: 'stub' })] } }),
      ),
    ).toEqual(['TEST_ONLY_VALIDATOR']);
    const pending = {
      id: 'res',
      kind: 'tool',
      name: 'r',
      source: 's',
      licence: { id: 'x', commercialUse: 'unknown', shareAlike: 'unknown', attribution: 'unknown' },
      audit: { status: 'pending', auditedAt: null, auditor: null, notes: '' },
      allowedUses: [],
    };
    expect(
      lint(
        autoBundle(evidence(), {
          validators: { validators: [validator({ resources: ['res'] })] },
          resources: { resources: [pending] },
        }),
      ),
    ).toEqual(['RESOURCE_NOT_CLEARED']);
  });

  it('fails on an invalid bundle part', () => {
    expect(lint(setup({ speech: { languageCode: 'zz-alpha', source: 'cloud' } }))).toEqual([
      'PART_INVALID',
    ]);
  });

  it('fails on an item that uses an undeclared content type', () => {
    const root = setup();
    const dir = path.join(root, 'fixtures', 'course-x');
    mkdirSync(dir, { recursive: true });
    const item = (itemId: string, contentType?: string) => ({
      itemId,
      languageCode: 'zz-alpha',
      kind: 'text',
      ...(contentType ? { contentType } : {}),
    });
    writeFileSync(
      path.join(dir, 'items.json'),
      JSON.stringify([item('a'), item('b', 'text.sentnce')]),
    );
    expect(lint(root)).toEqual(['UNDECLARED_CONTENT_TYPE']);
    // T290: drafts and courses are private, so the repository lint checks fixtures only; drafts
    // are checked by `soro check` where the private repository is.
    for (const d of ['drafts', 'courses/course-y']) {
      const dir2 = path.join(root, d);
      mkdirSync(dir2, { recursive: true });
      const f = d === 'drafts' ? 'batch-1.json' : 'items.json';
      writeFileSync(path.join(dir2, f), JSON.stringify([item('c', 'text.word')]));
    }
    expect(lint(root)).toEqual(['UNDECLARED_CONTENT_TYPE']);
  });
});
