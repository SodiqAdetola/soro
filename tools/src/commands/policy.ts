// `soro policy show|set|publish|sync|lint` (contracts/tools-cli.md; contracts/language-bundle.md
// "Publishing and drift detection"; FR-061 to FR-064; constitution Principle IV v2.0.0).
//
// show     the declared policy (bundle) beside the effective one (backend `content_policy_state`).
// set      writes a new policy version and change-log entry. A move to `auto_with_audit` needs an
//          agreement report (`content_agreement_report`) that meets the bar, scoring validators,
//          no `testOnly` adapter and only cleared resources; it is published by `publish` once the
//          pull request merges. A move to `human` or `shadow` needs only a rationale and is
//          published at once, so tightening is never delayed.
// publish  sends the declared version to `policy_publish`, which re-checks the cited evidence.
// sync     appends the backend's `autoRevert` rows (by `changeId`) and bumps the version.
// lint     repository only, run in CI: no network and no credentials.
//
// Backend request and response shapes (the functions arrive in Phase 8b; contracts/backend-api.md):
//   rpc/content_agreement_report {language_code, content_type, threshold} → PolicyEvidence
//   rpc/content_policy_state {language_code} → [{language_code, content_type, declared_version,
//                                               declared_mode, effective_mode, reverted_at}]
//   rpc/policy_publish {language_code, policy, changes} → {publishedVersion}
//   GET approval_policy_changes?reason=eq.autoRevert → [{id, language_code, content_type, from_mode,
//                                                       to_mode, reason, rationale, at, …}]
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  approvalModeSchema,
  canEnableAutoWithAudit,
  canonicalJson,
  contentTypeSchema,
  policyEvidenceSchema,
  undeclaredContentTypes,
  type ApprovalMode,
  type ApprovalPolicy,
  type PolicyChange,
  type PolicyEntry,
  type PolicyEvidence,
} from '@soro/content-schema';
import { get, post, type FetchFn } from '../lib/backend.ts';
import {
  bundleDir,
  formatBundleError,
  listBundles,
  loadBundle,
  PART_FILES,
  type LoadedBundle,
} from '../lib/bundle.ts';
import { failed, UsageError, type Command, type Outcome } from '../lib/command.ts';
import type { Issue } from '../lib/issues.ts';
import { contentRoot } from '../lib/paths.ts';
import { defaultRegistry, type AdapterRegistry } from '../validators/registry.ts';

export type PolicyDeps = { fetchFn: FetchFn; registry: AdapterRegistry; now: () => Date };

const iso = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');

const testOnlyAdapters = (bundle: LoadedBundle, registry: AdapterRegistry) =>
  new Set(
    bundle.validators.validators
      .map((v) => v.adapter)
      .filter((a) => registry.lookup(a)?.testOnly === true),
  );

function loadOrFail(root: string, code: string, registry: AdapterRegistry) {
  const r = loadBundle(root, code, { registry });
  return r.ok
    ? { bundle: r.value }
    : {
        outcome: {
          ok: false,
          errors: r.error.map((e) => ({ code: e.code, message: formatBundleError(e) })),
          warnings: [],
        } satisfies Outcome,
      };
}

/** Writes the policy and change log. Each file is written to a temporary name and renamed. */
function writePolicyFiles(dir: string, policy: ApprovalPolicy, log: readonly PolicyChange[]) {
  for (const [file, value] of [
    [PART_FILES.approvalPolicy, policy],
    [PART_FILES.policyChangelog, log],
  ] as const) {
    const target = path.join(dir, file);
    writeFileSync(`${target}.tmp`, JSON.stringify(value, null, 2) + '\n');
    renameSync(`${target}.tmp`, target);
  }
}

const publishBody = (
  bundle: { languageCode: string },
  policy: ApprovalPolicy,
  log: readonly PolicyChange[],
) => ({
  language_code: bundle.languageCode,
  policy,
  changes: log.filter((c) => c.policyVersion === policy.version),
});

const requireString = (values: Record<string, unknown>, name: string): string => {
  const v = values[name];
  if (typeof v !== 'string' || !v.trim()) throw new UsageError(`--${name} is required`);
  return v.trim();
};

const optionalShare = (values: Record<string, unknown>, name: string): number | undefined => {
  const v = values[name];
  if (v === undefined) return undefined;
  const n = Number(v);
  if (typeof v !== 'string' || !Number.isFinite(n) || n < 0 || n > 1) {
    throw new UsageError(`--${name} must be a number from 0 to 1`);
  }
  return n;
};

function setCommand(deps: PolicyDeps): Command {
  return {
    name: 'policy set',
    summary: 'Write a new policy version and change-log entry for one language and content type.',
    usage:
      'soro policy set --language <code> --type <contentType> --mode human|shadow|auto_with_audit --rationale <text> [--threshold <0-1>] [--audit-rate <0-1>] [--content <dir>]',
    options: {
      language: { type: 'string' },
      type: { type: 'string' },
      mode: { type: 'string' },
      rationale: { type: 'string' },
      threshold: { type: 'string' },
      'audit-rate': { type: 'string' },
      content: { type: 'string' },
    },
    async run(values, ctx) {
      const language = requireString(values, 'language');
      const contentType = requireString(values, 'type');
      if (!contentTypeSchema.safeParse(contentType).success) {
        throw new UsageError(`--type ${contentType} is not a content type`);
      }
      const mode = approvalModeSchema.safeParse(requireString(values, 'mode'));
      if (!mode.success) throw new UsageError('--mode must be human, shadow or auto_with_audit');
      const rationale = requireString(values, 'rationale');
      const threshold = optionalShare(values, 'threshold');
      const auditRate = optionalShare(values, 'audit-rate');

      const root = contentRoot(values, ctx);
      const loaded = loadOrFail(root, language, deps.registry);
      if (!loaded.bundle) return loaded.outcome;
      const bundle = loaded.bundle;
      const policy = bundle.approvalPolicy;
      const current = policy.contentTypes[contentType];
      // A newly declared finer type starts from its kind's entry.
      const base = current ?? policy.contentTypes[contentType.split('.')[0]!];
      if (!base)
        return failed(
          'UNDECLARED_CONTENT_TYPE',
          `${language} declares no ${contentType.split('.')[0]}`,
        );

      const to: ApprovalMode = mode.data;
      const { auditRate: _old, ...rest } = base;
      const entry: PolicyEntry =
        to === 'auto_with_audit'
          ? {
              ...base,
              mode: to,
              threshold: threshold ?? base.threshold,
              auditRate: auditRate ?? base.auditRate ?? NaN,
            }
          : { ...rest, mode: to, threshold: threshold ?? base.threshold };
      if (to === 'auto_with_audit' && !(entry.auditRate! > 0 && entry.auditRate! <= 1)) {
        throw new UsageError(
          '--audit-rate is required for auto_with_audit (greater than 0, at most 1)',
        );
      }

      let evidence: PolicyEvidence | null = null;
      if (to === 'auto_with_audit') {
        const r = await post(deps.fetchFn, ctx, '/rest/v1/rpc/content_agreement_report', {
          language_code: language,
          content_type: contentType,
          threshold: entry.threshold,
        });
        if (!r.ok) return r.outcome;
        const report = policyEvidenceSchema.safeParse(r.data);
        if (!report.success) return failed('REPORT_INVALID', 'the agreement report is malformed');
        const decision = canEnableAutoWithAudit(
          report.data,
          { contentType, threshold: entry.threshold, bar: entry.bar },
          {
            validators: bundle.validators.validators,
            resources: bundle.resources.resources,
            history: bundle.history,
            testOnlyAdapters: testOnlyAdapters(bundle, deps.registry),
          },
        );
        if (!decision.ok) {
          return {
            ok: false,
            errors: decision.reasons.map((code) => ({
              code,
              message: `${language} ${contentType}`,
            })),
            warnings: [],
          };
        }
        evidence = report.data;
      }

      const version = policy.version + 1;
      const next: ApprovalPolicy = {
        ...policy,
        version,
        contentTypes: { ...policy.contentTypes, [contentType]: entry },
      };
      const change: PolicyChange = {
        changeId: `${policy.policyId}.v${version}.${contentType}`,
        at: iso(deps.now()),
        policyVersion: version,
        contentType,
        from: current?.mode ?? null,
        to,
        entry,
        reason: 'manual',
        rationale,
        evidence,
        actor: ctx.env.SORO_ACTOR ?? 'maintainer',
      };
      const log = [...bundle.policyChangelog, change];
      writePolicyFiles(bundle.dir, next, log);
      const check = loadBundle(root, language, { registry: deps.registry });
      if (!check.ok) {
        // Never leave an invalid bundle behind.
        writePolicyFiles(bundle.dir, policy, bundle.policyChangelog);
        return {
          ok: false,
          errors: check.error.map((e) => ({ code: e.code, message: formatBundleError(e) })),
          warnings: [],
        };
      }

      const data = { language, contentType, version, mode: to, published: false };
      if (to === 'auto_with_audit') {
        return {
          ok: true,
          data,
          errors: [],
          warnings: [
            {
              code: 'PUBLISH_AFTER_MERGE',
              message: `run soro policy publish --language ${language} once the pull request merges`,
            },
          ],
        };
      }
      // More oversight takes effect at once.
      const r = await post(
        deps.fetchFn,
        ctx,
        '/rest/v1/rpc/policy_publish',
        publishBody(bundle, next, log),
      );
      if (!r.ok) {
        return {
          ...r.outcome,
          warnings: [
            {
              code: 'NOT_PUBLISHED',
              message: 'the change is written locally; run soro policy publish',
            },
          ],
        };
      }
      return { ok: true, data: { ...data, published: true }, errors: [], warnings: [] };
    },
  };
}

function publishCommand(deps: PolicyDeps): Command {
  return {
    name: 'policy publish',
    summary: 'Publish the declared policy version to the backend (maintainer, after merge).',
    usage: 'soro policy publish --language <code> [--content <dir>]',
    options: { language: { type: 'string' }, content: { type: 'string' } },
    async run(values, ctx) {
      const language = requireString(values, 'language');
      const loaded = loadOrFail(contentRoot(values, ctx), language, deps.registry);
      if (!loaded.bundle) return loaded.outcome;
      const { bundle } = loaded;
      const r = await post(
        deps.fetchFn,
        ctx,
        '/rest/v1/rpc/policy_publish',
        publishBody(bundle, bundle.approvalPolicy, bundle.policyChangelog),
      );
      if (!r.ok) return r.outcome;
      return {
        ok: true,
        data: { language, version: bundle.approvalPolicy.version, result: r.data },
        errors: [],
        warnings: [],
      };
    },
  };
}

type RevertRow = {
  id: string;
  language_code: string;
  content_type: string;
  from_mode: ApprovalMode;
  to_mode: ApprovalMode;
  reason: string;
  rationale: string;
  at: string;
};

function syncCommand(deps: PolicyDeps): Command {
  return {
    name: 'policy sync',
    summary: 'Append the backend’s automatic reversions to the bundle change logs (maintainer).',
    usage: 'soro policy sync [--language <code>] [--content <dir>]',
    options: { language: { type: 'string' }, content: { type: 'string' } },
    async run(values, ctx) {
      const only = typeof values.language === 'string' ? values.language : undefined;
      const query = `reason=eq.autoRevert&select=*&order=at.asc${only ? `&language_code=eq.${encodeURIComponent(only)}` : ''}`;
      const r = await get(deps.fetchFn, ctx, `/rest/v1/approval_policy_changes?${query}`);
      if (!r.ok) return r.outcome;
      const rows = (Array.isArray(r.data) ? (r.data as RevertRow[]) : []).filter(
        (row) => row.reason === 'autoRevert',
      );
      const root = contentRoot(values, ctx);
      const appended: { language: string; changeId: string; version: number }[] = [];
      const errors: Issue[] = [];
      for (const language of [...new Set(rows.map((row) => row.language_code))].sort()) {
        const loaded = loadOrFail(root, language, deps.registry);
        if (!loaded.bundle) {
          errors.push(...loaded.outcome.errors);
          continue;
        }
        const { bundle } = loaded;
        const known = new Set(bundle.policyChangelog.map((c) => c.changeId));
        let policy = bundle.approvalPolicy;
        const log = [...bundle.policyChangelog];
        for (const row of rows.filter((x) => x.language_code === language && !known.has(x.id))) {
          const currentEntry = policy.contentTypes[row.content_type];
          if (!currentEntry) {
            errors.push({
              code: 'UNDECLARED_CONTENT_TYPE',
              message: `${language} ${row.content_type}`,
            });
            continue;
          }
          const { auditRate: _drop, ...rest } = currentEntry;
          const entry: PolicyEntry = { ...rest, mode: 'shadow' };
          const version = policy.version + 1;
          log.push({
            changeId: row.id,
            at: row.at,
            policyVersion: version,
            contentType: row.content_type,
            from: currentEntry.mode,
            to: 'shadow',
            entry,
            reason: 'autoRevert',
            rationale: row.rationale,
            evidence: null,
            actor: 'backend',
          });
          policy = {
            ...policy,
            version,
            contentTypes: { ...policy.contentTypes, [row.content_type]: entry },
          };
          appended.push({ language, changeId: row.id, version });
        }
        if (policy !== bundle.approvalPolicy) writePolicyFiles(bundle.dir, policy, log);
      }
      return { ok: errors.length === 0, data: { appended }, errors, warnings: [] };
    },
  };
}

function showCommand(deps: PolicyDeps): Command {
  return {
    name: 'policy show',
    summary: 'Show the declared and effective policy for each content type.',
    usage: 'soro policy show [--language <code>] [--content <dir>]',
    options: { language: { type: 'string' }, content: { type: 'string' } },
    async run(values, ctx) {
      const root = contentRoot(values, ctx);
      const codes = typeof values.language === 'string' ? [values.language] : listBundles(root);
      const r = await post(deps.fetchFn, ctx, '/rest/v1/rpc/content_policy_state', {
        language_code: typeof values.language === 'string' ? values.language : null,
      });
      if (!r.ok) return r.outcome;
      const rows = Array.isArray(r.data)
        ? (r.data as {
            language_code: string;
            content_type: string;
            effective_mode: string;
            reverted_at: string | null;
          }[])
        : [];
      const languages: Record<string, Record<string, unknown>> = {};
      const errors: Issue[] = [];
      for (const code of codes) {
        const loaded = loadOrFail(root, code, deps.registry);
        if (!loaded.bundle) {
          errors.push(...loaded.outcome.errors);
          continue;
        }
        const policy = loaded.bundle.approvalPolicy;
        languages[code] = Object.fromEntries(
          Object.entries(policy.contentTypes).map(([type, entry]) => {
            const row = rows.find((x) => x.language_code === code && x.content_type === type);
            return [
              type,
              {
                declaredVersion: policy.version,
                declaredMode: entry.mode,
                effectiveMode: row?.effective_mode ?? null,
                revertedAt: row?.reverted_at ?? null,
              },
            ];
          }),
        );
      }
      return { ok: errors.length === 0, data: { languages }, errors, warnings: [] };
    },
  };
}

export type LintOptions = {
  contentRoot: string;
  registry: AdapterRegistry;
  /** The change log at the merge base, or undefined if the bundle is new there. */
  baseChangelog?: (languageCode: string) => unknown[] | undefined;
};

/** Item files the lint checks for undeclared content types: every course's and fixture's
 * `items.json`, and every draft file under `drafts/`. */
function itemFiles(root: string): string[] {
  const out: string[] = [];
  for (const d of ['courses', 'fixtures']) {
    const dir = path.join(root, d);
    if (!existsSync(dir)) continue;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name, 'items.json');
      if (e.isDirectory() && existsSync(f)) out.push(f);
    }
  }
  const walk = (dir: string): void => {
    if (!existsSync(dir)) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.json')) out.push(p);
    }
  };
  walk(path.join(root, 'drafts'));
  return out.sort();
}

/** `soro policy lint`: checks only what the repository can show (contracts/language-bundle.md). */
export function lintPolicies(opts: LintOptions): Issue[] {
  const issues: Issue[] = [];
  const bundles = new Map<string, LoadedBundle>();
  for (const code of listBundles(opts.contentRoot)) {
    if (code.startsWith('.')) continue;
    const r = loadBundle(opts.contentRoot, code, { registry: opts.registry });
    if (!r.ok) {
      for (const e of r.error)
        issues.push({ code: e.code, message: formatBundleError(e), path: e.part });
      continue;
    }
    const bundle = r.value;
    bundles.set(code, bundle);

    // Append-only: every entry at the merge base is still there, unchanged and in order.
    const base = opts.baseChangelog?.(code);
    if (base) {
      for (const [i, old] of base.entries()) {
        const now = bundle.policyChangelog[i];
        const id = (old as { changeId?: unknown })?.changeId;
        if (!bundle.policyChangelog.some((c) => c.changeId === id)) {
          issues.push({ code: 'CHANGELOG_ENTRY_REMOVED', message: `${code}: ${String(id)}` });
        } else if (!now || canonicalJson(now) !== canonicalJson(old)) {
          issues.push({ code: 'CHANGELOG_EDITED', message: `${code}: entry ${i} (${String(id)})` });
        }
      }
    }

    // Every auto_with_audit entry is backed by recorded evidence that meets its bar.
    for (const [type, entry] of Object.entries(bundle.approvalPolicy.contentTypes)) {
      if (entry.mode !== 'auto_with_audit') continue;
      const move = bundle.policyChangelog
        .filter((c) => c.contentType === type && c.to === 'auto_with_audit')
        .at(-1);
      if (!move?.evidence) {
        issues.push({ code: 'EVIDENCE_MISSING', message: `${code} ${type}` });
        continue;
      }
      const decision = canEnableAutoWithAudit(
        move.evidence,
        { contentType: type, threshold: entry.threshold, bar: entry.bar },
        {
          validators: bundle.validators.validators,
          resources: bundle.resources.resources,
          history: bundle.history,
          testOnlyAdapters: testOnlyAdapters(bundle, opts.registry),
        },
      );
      if (!decision.ok)
        for (const reason of decision.reasons)
          issues.push({ code: reason, message: `${code} ${type}` });
    }
  }

  // Every item in the repository uses a content type its language declares.
  for (const file of itemFiles(opts.contentRoot)) {
    let items: unknown;
    try {
      items = JSON.parse(readFileSync(file, 'utf8'));
    } catch (e) {
      issues.push({ code: 'ITEMS_FILE_INVALID', path: file, message: (e as Error).message });
      continue;
    }
    if (!Array.isArray(items)) continue;
    const rel = path.relative(opts.contentRoot, file);
    for (const raw of items as {
      itemId?: unknown;
      languageCode?: unknown;
      kind?: unknown;
      contentType?: unknown;
    }[]) {
      const lang = raw?.languageCode;
      if (typeof lang !== 'string' || typeof raw.kind !== 'string') continue;
      const bundle = bundles.get(lang);
      const item = {
        itemId: String(raw.itemId),
        kind: raw.kind,
        ...(typeof raw.contentType === 'string' ? { contentType: raw.contentType } : {}),
      };
      if (!bundle) {
        if (!listBundles(opts.contentRoot).includes(lang)) {
          issues.push({ code: 'BUNDLE_NOT_FOUND', path: rel, itemId: item.itemId, message: lang });
        }
        continue;
      }
      for (const u of undeclaredContentTypes(bundle.approvalPolicy, [item])) {
        issues.push({
          code: 'UNDECLARED_CONTENT_TYPE',
          path: rel,
          itemId: u.itemId,
          message: u.contentType,
        });
      }
    }
  }
  return issues;
}

/** Reads each bundle's change log at `ref` with `git show`. Local only: no network. */
function gitBaseChangelog(repoRoot: string, root: string, ref: string) {
  return (code: string): unknown[] | undefined => {
    const rel = path.relative(
      repoRoot,
      path.join(bundleDir(root, code), PART_FILES.policyChangelog),
    );
    try {
      const text = execFileSync('git', ['show', `${ref}:${rel.split(path.sep).join('/')}`], {
        cwd: repoRoot,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const parsed = JSON.parse(text) as unknown;
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return undefined; // the bundle is new since the merge base
    }
  };
}

function lintCommand(deps: PolicyDeps): Command {
  return {
    name: 'policy lint',
    summary:
      'Check the approval policies from the repository alone (CI; no backend, no credentials).',
    usage: 'soro policy lint [--base <git ref>] [--content <dir>]',
    options: { base: { type: 'string' }, content: { type: 'string' } },
    async run(values, ctx) {
      const root = contentRoot(values, ctx);
      const base = typeof values.base === 'string' ? values.base : undefined;
      if (base) {
        try {
          execFileSync('git', ['rev-parse', '--verify', '--quiet', `${base}^{commit}`], {
            cwd: ctx.repoRoot,
            stdio: 'ignore',
          });
        } catch {
          return failed('BASE_UNAVAILABLE', `cannot read ${base}; fetch it first`);
        }
      }
      const errors = lintPolicies({
        contentRoot: root,
        registry: deps.registry,
        ...(base ? { baseChangelog: gitBaseChangelog(ctx.repoRoot, root, base) } : {}),
      });
      const warnings: Issue[] = base
        ? []
        : [
            {
              code: 'BASE_NOT_CHECKED',
              message: 'pass --base <merge base> to check the change log is append-only',
            },
          ];
      return {
        ok: errors.length === 0,
        data: { bundles: listBundles(root).length },
        errors,
        warnings,
      };
    },
  };
}

export function policyCommands(
  deps: PolicyDeps = {
    fetchFn: (u, i) => fetch(u, i),
    registry: defaultRegistry,
    now: () => new Date(),
  },
): Command[] {
  return [
    showCommand(deps),
    setCommand(deps),
    publishCommand(deps),
    syncCommand(deps),
    lintCommand(deps),
  ];
}
