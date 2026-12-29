// Running validators and combining their results (contracts/language-bundle.md "Validator
// interface"; T177). Running fails closed: a throw, a timeout or malformed output is `error`, so the
// item goes to a human. The verdict is computed the same way under every policy mode; only
// `auto_with_audit` acts on it.
import { checkKindOf, type ContentItem } from '@soro/content-schema';
import {
  parseAdapterOutput,
  type CheckResult,
  type ValidateRequest,
  type ValidationResult,
  type Validator,
} from './interface.ts';

export const DEFAULT_TIMEOUT_MS = 30_000;

const errorResult = (v: Validator, checkId: string, message: string): CheckResult => ({
  checkId,
  adapter: v.adapter,
  adapterVersion: v.version,
  verdict: 'error',
  score: 0,
  details: [{ message }],
});

/** Runs one validator for one check, never throwing. */
export async function safeValidate(
  v: Validator,
  req: ValidateRequest,
  checkId: string,
  opts: { timeoutMs?: number } = {},
): Promise<CheckResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    });
    const raw: unknown = await Promise.race([v.validate(req), timeout]);
    const out = parseAdapterOutput(raw);
    if (!out) return errorResult(v, checkId, 'malformed output');
    return { checkId, adapter: v.adapter, adapterVersion: v.version, ...out };
  } catch (e) {
    return errorResult(v, checkId, (e as Error).message || 'error');
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export type WeightedCheck = { result: CheckResult; weight: number; informational?: boolean };

/** One ValidationResult from the checks of one run. The score is the quality checks' alone: a sound
 * record says nothing about the content. An integrity failure still never earns `approve`. */
export function aggregate(params: {
  runId: string;
  item: Pick<ContentItem, 'itemId' | 'version'>;
  at: string;
  threshold: number;
  checks: readonly WeightedCheck[];
}): ValidationResult {
  const counted = params.checks.filter(
    (c) => !c.informational && c.weight > 0 && checkKindOf(c.result) === 'quality',
  );
  const total = counted.reduce((n, c) => n + c.weight, 0);
  const score = total ? counted.reduce((n, c) => n + c.weight * c.result.score, 0) / total : 0;
  const blocked = params.checks.some((c) => ['fail', 'error'].includes(c.result.verdict));
  return {
    runId: params.runId,
    itemId: params.item.itemId,
    itemVersion: params.item.version,
    at: params.at,
    score,
    verdict: !blocked && total > 0 && score >= params.threshold ? 'approve' : 'review',
    checks: params.checks.map((c) => ({ ...c.result, kind: checkKindOf(c.result) })),
  };
}
