// `loadBundle(contentRoot, languageCode)` (contracts/language-bundle.md; research A17; FR-065 to
// FR-067). Reads `<contentRoot>/languages/<languageCode>/`, validates every part with
// content-schema, and fails closed: a missing or invalid required part is an error, and an
// absent optional part takes its safe default. No code path here names a language
// (Principle I): it receives a code and reads that bundle.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import {
  aiRoutingSchema,
  approvalPolicySchema,
  canonicalJson,
  languageBundleSchema,
  languageProfileSchema,
  policyChangelogSchema,
  policyHistoryFrom,
  resourcesFileSchema,
  speechConfigSchema,
  TTS_NO_PROVIDER,
  ttsConfigSchema,
  validatorApplies,
  validatorsFileSchema,
  type LanguageBundle,
  type PolicyHistory,
} from '@soro/content-schema';
import { TTS_PROVIDERS } from '@soro/ai';
import { defaultRegistry, type AdapterRegistry } from '../validators/registry.ts';
import { failed, type Outcome } from './command.ts';

export type BundleErrorCode =
  | 'BUNDLE_NOT_FOUND'
  | 'APPROVAL_POLICY_MISSING'
  | 'CHANGELOG_MISSING'
  | 'PROFILE_MISSING'
  | 'PART_INVALID'
  | 'DIRECTORY_MISMATCH'
  | 'UNKNOWN_ADAPTER'
  | 'UNKNOWN_TTS_PROVIDER'
  | 'AUTO_WITHOUT_VALIDATORS'
  | 'POLICY_HISTORY_INVALID'
  | 'POLICY_VERSION_MISMATCH';

export type BundleError = {
  code: BundleErrorCode;
  languageCode: string;
  /** The bundle file the problem is in. */
  part?: string;
  message?: string;
};

export type LoadedBundle = LanguageBundle & { history: PolicyHistory; dir: string };

export type LoadResult = { ok: true; value: LoadedBundle } | { ok: false; error: BundleError[] };

export type LoadOptions = {
  /** A course's target and base languages need a profile (contracts/language-bundle.md). */
  requireProfile?: boolean;
  registry?: AdapterRegistry;
  /** Text-to-speech adapter names `tts.json` may use (default: those `ai/` registers). */
  ttsProviders?: readonly string[];
};

export const PART_FILES = {
  profile: 'profile.json',
  approvalPolicy: 'approval-policy.json',
  policyChangelog: 'policy-changelog.json',
  validators: 'validators.json',
  resources: 'resources.json',
  speech: 'speech.json',
  aiRouting: 'ai-routing.json',
  tts: 'tts.json',
} as const;

type SafeParser = {
  safeParse(
    v: unknown,
  ):
    | { success: true; data: unknown }
    | { success: false; error: { issues: { message: string; path: PropertyKey[] }[] } };
};

const PART_SCHEMAS: Record<keyof typeof PART_FILES, SafeParser> = {
  profile: languageProfileSchema,
  approvalPolicy: approvalPolicySchema,
  policyChangelog: policyChangelogSchema,
  validators: validatorsFileSchema,
  resources: resourcesFileSchema,
  speech: speechConfigSchema,
  aiRouting: aiRoutingSchema,
  tts: ttsConfigSchema,
};

export const bundlesDir = (contentRoot: string) => path.join(contentRoot, 'languages');
export const bundleDir = (contentRoot: string, languageCode: string) =>
  path.join(bundlesDir(contentRoot), languageCode);

/** Every bundle directory under `<contentRoot>/languages/`, sorted. */
export function listBundles(contentRoot: string): string[] {
  const dir = bundlesDir(contentRoot);
  return existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
        .sort()
    : [];
}

export function loadBundle(
  contentRoot: string,
  languageCode: string,
  opts: LoadOptions = {},
): LoadResult {
  const registry = opts.registry ?? defaultRegistry;
  const dir = bundleDir(contentRoot, languageCode);
  const errors: BundleError[] = [];
  const err = (code: BundleErrorCode, part?: string, message?: string) =>
    errors.push({ code, languageCode, ...(part ? { part } : {}), ...(message ? { message } : {}) });
  if (!existsSync(dir)) {
    err('BUNDLE_NOT_FOUND', undefined, dir);
    return { ok: false, error: errors };
  }

  const parts: Partial<Record<keyof typeof PART_FILES, unknown>> = {};
  for (const [key, file] of Object.entries(PART_FILES) as [keyof typeof PART_FILES, string][]) {
    const full = path.join(dir, file);
    if (!existsSync(full)) continue;
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(full, 'utf8'));
    } catch (e) {
      err('PART_INVALID', file, (e as Error).message);
      continue;
    }
    const parsed = PART_SCHEMAS[key].safeParse(raw);
    if (!parsed.success) {
      const issues = parsed.error.issues.map(
        (i) => `${i.path.map(String).join('.')}: ${i.message}`,
      );
      err('PART_INVALID', file, issues.join('; '));
      continue;
    }
    parts[key] = parsed.data;
    const code = (parsed.data as { languageCode?: unknown }).languageCode;
    if (typeof code === 'string' && code !== languageCode) {
      err('DIRECTORY_MISMATCH', file, `${file} says ${code}`);
    }
  }
  const present = (key: keyof typeof PART_FILES) => existsSync(path.join(dir, PART_FILES[key]));
  if (!present('approvalPolicy')) err('APPROVAL_POLICY_MISSING', PART_FILES.approvalPolicy);
  if (!present('policyChangelog')) err('CHANGELOG_MISSING', PART_FILES.policyChangelog);
  if (!present('profile') && opts.requireProfile) err('PROFILE_MISSING', PART_FILES.profile);
  if (errors.length) return { ok: false, error: errors };

  const assembled = languageBundleSchema.safeParse({
    languageCode,
    ...(parts.profile ? { profile: parts.profile } : {}),
    approvalPolicy: parts.approvalPolicy,
    policyChangelog: parts.policyChangelog,
    validators: parts.validators ?? { validators: [] },
    resources: parts.resources ?? { resources: [] },
    speech: parts.speech ?? { languageCode, source: 'none' },
    ...(parts.aiRouting ? { aiRouting: parts.aiRouting } : {}),
    tts: parts.tts ?? { languageCode, provider: TTS_NO_PROVIDER },
  });
  if (!assembled.success) {
    for (const i of assembled.error.issues) {
      err('PART_INVALID', String(i.path[0] ?? ''), i.message);
    }
    return { ok: false, error: errors };
  }
  const bundle = assembled.data;

  for (const v of bundle.validators.validators) {
    if (!registry.lookup(v.adapter)) {
      err('UNKNOWN_ADAPTER', PART_FILES.validators, `${v.id}: ${v.adapter}`);
    }
  }
  const ttsProviders = opts.ttsProviders ?? TTS_PROVIDERS;
  if (bundle.tts.provider !== TTS_NO_PROVIDER && !ttsProviders.includes(bundle.tts.provider)) {
    err('UNKNOWN_TTS_PROVIDER', PART_FILES.tts, bundle.tts.provider);
  }
  // FR-066: auto_with_audit needs at least one scoring validator for that content type.
  for (const [type, entry] of Object.entries(bundle.approvalPolicy.contentTypes)) {
    if (entry.mode !== 'auto_with_audit') continue;
    const scoring = bundle.validators.validators.some(
      (v) => !v.informational && v.contentTypes.some((t) => validatorApplies(t, type)),
    );
    if (!scoring) err('AUTO_WITHOUT_VALIDATORS', PART_FILES.approvalPolicy, type);
  }

  const history = policyHistoryFrom(bundle.approvalPolicy, bundle.policyChangelog);
  if (!history.ok) {
    err('POLICY_HISTORY_INVALID', PART_FILES.policyChangelog, history.error);
  } else {
    const latest = history.value.versions.at(-1)!;
    if (
      latest.version !== bundle.approvalPolicy.version ||
      canonicalJson(latest.contentTypes) !== canonicalJson(bundle.approvalPolicy.contentTypes)
    ) {
      err(
        'POLICY_VERSION_MISMATCH',
        PART_FILES.approvalPolicy,
        `the change log rebuilds version ${latest.version}`,
      );
    }
  }
  if (errors.length || !history.ok) return { ok: false, error: errors };
  return { ok: true, value: { ...bundle, history: history.value, dir } };
}

/** One line per error, for command output. */
export const formatBundleError = (e: BundleError) =>
  [e.code, e.languageCode, e.part, e.message].filter(Boolean).join('  ');

/** The refusal when a command needs languages whose files cannot be read: which file, and why, so
 * the reason can be shown as it is (the console shows this message). */
export function bundleInvalid(...results: LoadResult[]): Outcome {
  const errors = results.flatMap((r) => (r.ok ? [] : r.error));
  return failed(
    'BUNDLE_INVALID',
    errors
      .map((e) =>
        [[e.languageCode, e.part].filter(Boolean).join('/'), e.message ?? e.code].join(': '),
      )
      .join('; '),
  );
}
