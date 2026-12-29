// `soro check --language <code> [--items a,b]` (T130; contracts/tools-cli.md;
// contracts/language-bundle.md "Validator interface"). Runs every draft of a language through the
// core checks and the bundle's validators, records each ValidationResult with
// `content_record_checks`, and, only when the item's exact content type is effectively
// `auto_with_audit` on the server and the verdict is `approve`, asks `content_auto_approve`; the
// backend decides and may sample the item for audit. Under `human` and `shadow` it never requests
// approval. It makes no AI call of its own: an AI-backed validator is an adapter like any other.
//
// `--recheck` (spec 002, added 2026-12-29) runs the same checks again on items already checked or
// in review, after their record or a check was fixed: `content_record_recheck` replaces the result
// the reviewer sees and leaves the status alone. It never requests approval.
import { randomUUID } from 'node:crypto';
import {
  contentTypeOf,
  policyEntryFor,
  validatorApplies,
  type ContentItem,
} from '@soro/content-schema';
import { get, post, type FetchFn } from '../lib/backend.ts';
import { formatBundleError, loadBundle } from '../lib/bundle.ts';
import { failed, UsageError, type Command } from '../lib/command.ts';
import type { Issue } from '../lib/issues.ts';
import { contentRoot } from '../lib/paths.ts';
import { aggregate, safeValidate, type WeightedCheck } from '../validators/aggregate.ts';
import { coreChecks } from '../validators/core.ts';
import {
  createValidator,
  defaultRegistry,
  resolveResources,
  type AdapterRegistry,
} from '../validators/registry.ts';

type Row = {
  item_id: string;
  version: number;
  language_code: string;
  kind: string;
  content_type: string | null;
  text: string | null;
  media_path: string | null;
  sha256: string | null;
  bytes: number | null;
  provenance: unknown;
  approval: Record<string, unknown>;
  withdrawn: boolean;
};

const COLUMNS =
  'item_id,version,language_code,kind,content_type,text,media_path,sha256,bytes,provenance,approval,withdrawn';

const itemOf = (r: Row): ContentItem =>
  ({
    itemId: r.item_id,
    version: r.version,
    languageCode: r.language_code,
    kind: r.kind,
    ...(r.content_type && r.content_type !== r.kind ? { contentType: r.content_type } : {}),
    ...(r.text !== null ? { text: r.text } : {}),
    ...(r.media_path !== null ? { mediaPath: r.media_path } : {}),
    ...(typeof r.sha256 === 'string' ? { sha256: r.sha256 } : {}),
    ...(typeof r.bytes === 'number' ? { bytes: r.bytes } : {}),
    provenance: r.provenance,
    approval: r.approval,
    withdrawn: r.withdrawn,
  }) as ContentItem;

export function checkCommand(
  fetchFn: FetchFn,
  now: () => Date = () => new Date(),
  registry: AdapterRegistry = defaultRegistry,
): Command {
  return {
    name: 'check',
    summary:
      'Validate drafts (core checks and the bundle validators), record the results, and request automatic approval only where the policy is auto_with_audit.',
    usage: 'soro check --language <code> [--items <id,id>] [--recheck] [--content <dir>]',
    options: {
      language: { type: 'string' },
      items: { type: 'string' },
      recheck: { type: 'boolean' },
      content: { type: 'string' },
    },
    async run(values, ctx) {
      if (typeof values.language !== 'string') throw new UsageError('--language is required');
      const lang = values.language;
      const bundle = loadBundle(contentRoot(values, ctx), lang, { registry });
      if (!bundle.ok) {
        return {
          ok: false,
          errors: bundle.error.map((e) => ({ code: e.code, message: formatBundleError(e) })),
          warnings: [],
        };
      }
      const b = bundle.value;
      if (!b.profile) return failed('PROFILE_MISSING', lang);
      const only = typeof values.items === 'string' ? new Set(values.items.split(',')) : undefined;

      const recheck = values.recheck === true;

      const enc = encodeURIComponent(lang);
      const status = recheck ? 'in.(auto_checked,in_review)' : 'eq.drafted';
      const drafts = await get(
        fetchFn,
        ctx,
        `/rest/v1/content_items?select=${COLUMNS}&approval_status=${status}&language_code=eq.${enc}&order=item_id,version`,
      );
      if (!drafts.ok) return drafts.outcome;
      const approved = await get(
        fetchFn,
        ctx,
        `/rest/v1/content_items?select=${COLUMNS}&approval_status=eq.approved&withdrawn=is.false&language_code=eq.${enc}`,
      );
      if (!approved.ok) return approved.outcome;
      const state = await post(fetchFn, ctx, '/rest/v1/rpc/content_policy_state', {
        language_code: lang,
      });
      if (!state.ok) return state.outcome;
      const effective = new Map(
        (state.data as { content_type: string; effective_mode: string }[]).map((s) => [
          s.content_type,
          s.effective_mode,
        ]),
      );
      const approvedItems = (approved.data as Row[]).map(itemOf);

      const errors: Issue[] = [];
      const results: Record<string, unknown>[] = [];
      for (const r of drafts.data as Row[]) {
        if (only && !only.has(r.item_id)) continue;
        const item = itemOf(r);
        const contentType = contentTypeOf(item);
        const entry = policyEntryFor(item, b.approvalPolicy);
        if (!entry.ok) {
          errors.push({
            code: 'UNDECLARED_CONTENT_TYPE',
            itemId: item.itemId,
            message: contentType,
          });
          continue;
        }
        const checks: WeightedCheck[] = coreChecks(item, {
          profile: b.profile,
          approvedItems,
        }).map((result) => ({ result, weight: 1 }));
        for (const cfg of b.validators.validators) {
          if (!cfg.contentTypes.some((t) => validatorApplies(t, contentType))) continue;
          const v = createValidator(registry, cfg.adapter);
          const result = v.ok
            ? await safeValidate(
                v.value,
                {
                  item,
                  profile: b.profile,
                  resources: resolveResources(cfg.resources, b.resources.resources),
                  options: cfg.options,
                },
                cfg.id,
              )
            : {
                checkId: cfg.id,
                adapter: cfg.adapter,
                adapterVersion: 'unknown',
                verdict: 'error' as const,
                score: 0,
                details: [{ message: v.message }],
              };
          checks.push({ result, weight: cfg.weight, informational: cfg.informational });
        }
        const at = now().toISOString();
        const runId = `check.${item.itemId}.v${item.version}.${randomUUID()}`;
        const validation = aggregate({
          runId,
          item,
          at,
          threshold: entry.entry.threshold,
          checks,
        });
        // Informational checks are flagged as such in the recorded result.
        const recordedChecks = validation.checks.map((c, i) =>
          checks[i]!.informational ? { ...c, informational: true } : c,
        );
        const rec = await post(
          fetchFn,
          ctx,
          `/rest/v1/rpc/${recheck ? 'content_record_recheck' : 'content_record_checks'}`,
          {
            item_id: item.itemId,
            version: item.version,
            validation: { ...validation, checks: recordedChecks },
          },
        );
        if (!rec.ok) {
          errors.push(...rec.outcome.errors.map((e) => ({ ...e, itemId: item.itemId })));
          continue;
        }
        const out: Record<string, unknown> = {
          itemId: item.itemId,
          version: item.version,
          contentType,
          verdict: validation.verdict,
          score: validation.score,
        };
        if (
          !recheck &&
          effective.get(contentType) === 'auto_with_audit' &&
          validation.verdict === 'approve'
        ) {
          const auto = await post(fetchFn, ctx, '/rest/v1/rpc/content_auto_approve', {
            item_id: item.itemId,
            version: item.version,
            seed: runId,
          });
          if (auto.ok) out.autoApproval = auto.data;
          else errors.push(...auto.outcome.errors.map((e) => ({ ...e, itemId: item.itemId })));
        }
        results.push(out);
      }
      return { ok: errors.length === 0, data: { items: results }, errors, warnings: [] };
    },
  };
}
