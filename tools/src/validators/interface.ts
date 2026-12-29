// The Validator interface (contracts/language-bundle.md "Validator interface"; research A19; T177).
// A validator is an adapter named in a bundle's validators.json. Its name names a tool or method,
// never a language (Principle I). Results are recorded with every ValidationResult.
import type { CheckKind, ContentItem, LanguageProfile, Resource } from '@soro/content-schema';

export const CHECK_VERDICTS = ['pass', 'flag', 'fail', 'error'] as const;
export type CheckVerdict = (typeof CHECK_VERDICTS)[number];

export type CheckDetail = {
  wordIndex?: number;
  message: string;
  expected?: string;
  actual?: string;
};

/** What an adapter returns, before the runner stamps the config's check ID on it. */
export type AdapterOutput = { verdict: CheckVerdict; score: number; details?: CheckDetail[] };

/** Parses untrusted adapter output; undefined when it is malformed. */
export function parseAdapterOutput(raw: unknown): AdapterOutput | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const o = raw as Record<string, unknown>;
  if (!CHECK_VERDICTS.includes(o.verdict as CheckVerdict)) return undefined;
  if (typeof o.score !== 'number' || !(o.score >= 0 && o.score <= 1)) return undefined;
  if (o.details !== undefined) {
    if (!Array.isArray(o.details)) return undefined;
    for (const d of o.details as unknown[]) {
      if (typeof d !== 'object' || d === null) return undefined;
      if (typeof (d as { message?: unknown }).message !== 'string') return undefined;
    }
  }
  return {
    verdict: o.verdict as CheckVerdict,
    score: o.score,
    ...(o.details ? { details: o.details as CheckDetail[] } : {}),
  };
}

export type CheckResult = {
  checkId: string;
  adapter: string;
  adapterVersion: string;
  verdict: CheckVerdict;
  /** 0–1. */
  score: number;
  /** Integrity or quality (content-schema `checkKindOf`); stamped by `aggregate`. */
  kind?: CheckKind;
  details?: CheckDetail[];
};

export type ValidationResult = {
  runId: string;
  itemId: string;
  itemVersion: number;
  at: string;
  /** Weighted mean of the non-informational quality checks. */
  score: number;
  /** `approve` only if no check is `fail` or `error` and `score >= threshold`. */
  verdict: 'approve' | 'review';
  checks: CheckResult[];
};

/** A resource the bundle's config references and the licence audit has cleared for validation. */
export type ResolvedResource = Resource;

export type ValidateRequest = {
  item: Pick<ContentItem, 'itemId' | 'version' | 'kind'> & Partial<ContentItem>;
  profile: LanguageProfile;
  resources: readonly ResolvedResource[];
  options: Record<string, unknown>;
};

export interface Validator {
  /** The registry name; never a language name. */
  readonly adapter: string;
  /** Recorded with every result. */
  readonly version: string;
  readonly testOnly?: boolean;
  validate(req: ValidateRequest): Promise<AdapterOutput | CheckResult>;
}
