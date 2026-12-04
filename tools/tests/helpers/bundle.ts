// Writes language bundles to a temporary content root for loader and policy tests
// (contracts/language-bundle.md). The codes are synthetic (`zz-*`), so no test names a real
// language. Each test changes one part.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

export const bar = () => ({
  minAgreement: 0.98,
  minSample: 300,
  maxFalseApprove: 0.01,
  auditWindow: 100,
});

export const shadowEntry = (): Json => ({ mode: 'shadow', threshold: 0.9, bar: bar() });
export const autoEntry = (): Json => ({
  mode: 'auto_with_audit',
  threshold: 0.9,
  auditRate: 0.1,
  bar: bar(),
});

export const evidence = (over: Json = {}): Json => ({
  reportId: 'report-1',
  window: { from: '2026-10-01T00:00:00Z', to: '2026-11-01T00:00:00Z' },
  threshold: 0.9,
  sampleSize: 400,
  agreement: 0.99,
  falseApproveRate: 0.005,
  perCheck: {},
  ...over,
});

export const KINDS = ['text', 'audio', 'image'] as const;

export const createdEntries = (at = '2026-11-28T12:00:00Z'): Json[] =>
  KINDS.map((contentType) => ({
    changeId: `created-${contentType}`,
    at,
    policyVersion: 1,
    contentType,
    from: null,
    to: 'shadow',
    entry: shadowEntry(),
    reason: 'created',
    rationale: 'Launch policy (constitution v2.0.0).',
    evidence: null,
    actor: 'maintainer',
  }));

/** A minimal valid profile for a synthetic code. */
export const synthProfile = (code: string): Json => ({
  languageCode: code,
  version: '1.0.0',
  script: 'Hebr',
  direction: 'rtl',
  segmentation: 'none',
  dimensions: [],
  inputEquivalences: [],
  speech: { stripDimensions: [], maxWordEditRatio: 0.34, defaultAcceptThreshold: 0.6 },
  reviewBaseline: 'Standard Synthetic',
  screenReaderLang: code,
});

export type BundleParts = {
  profile?: Json | null;
  approvalPolicy?: Json | null;
  policyChangelog?: Json[] | null;
  validators?: Json | null;
  resources?: Json | null;
  speech?: Json | null;
  aiRouting?: Json | null;
  tts?: Json | null;
};

const FILES: Record<keyof BundleParts, string> = {
  profile: 'profile.json',
  approvalPolicy: 'approval-policy.json',
  policyChangelog: 'policy-changelog.json',
  validators: 'validators.json',
  resources: 'resources.json',
  speech: 'speech.json',
  aiRouting: 'ai-routing.json',
  tts: 'tts.json',
};

/** The parts of a complete, valid bundle with the launch defaults (shadow everywhere). */
export function defaultParts(
  code: string,
): Required<BundleParts> & { profile: Json; approvalPolicy: Json; policyChangelog: Json[] } {
  return {
    profile: synthProfile(code),
    approvalPolicy: {
      languageCode: code,
      policyId: `${code}.approval`,
      version: 1,
      contentTypes: Object.fromEntries(KINDS.map((k) => [k, shadowEntry()])),
    },
    policyChangelog: createdEntries(),
    validators: null,
    resources: null,
    speech: null,
    aiRouting: null,
    tts: null,
  };
}

export const tempContentRoot = () => mkdtempSync(path.join(tmpdir(), 'soro-bundles-'));

/** Writes `<root>/languages/<dir>/`; a part set to null (or left at its default null) is not
 * written. */
export function writeBundle(root: string, dir: string, parts: BundleParts = {}): string {
  const all = { ...defaultParts(dir), ...parts };
  const bundleDir = path.join(root, 'languages', dir);
  mkdirSync(bundleDir, { recursive: true });
  for (const [key, file] of Object.entries(FILES) as [keyof BundleParts, string][]) {
    const value = all[key];
    if (value !== null && value !== undefined) {
      writeFileSync(path.join(bundleDir, file), JSON.stringify(value, null, 2) + '\n');
    }
  }
  return bundleDir;
}
