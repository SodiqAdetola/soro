// `soro language add <code> [--synthetic]` and `soro language export [--check]`
// (contracts/tools-cli.md; contracts/language-bundle.md; FR-067; constitution v2.0.0).
//
// add     scaffolds `content/languages/<code>/` with safe defaults: a profile template that fails
//         validation until it is filled in, the `shadow` policy for every content type with a
//         `created` change-log entry, and no validators, resources, speech source or routing
//         overrides. It also writes `docs/languages/<code>/licence-audit.md`. The checklist for
//         what comes next is docs/languages/adding-a-language.md.
// export  writes `backend/supabase/functions/_shared/languages.generated.json` (speech routing
//         and AI routing overrides only) from every bundle. `--check` fails if it is out of date.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  TTS_NO_PROVIDER,
  approvalPolicySchema,
  isSyntheticLanguageCode,
  languageCodeSchema,
  policyChangelogSchema,
  type ApprovalPolicy,
  type PolicyChange,
} from '@soro/content-schema';
import { failed, UsageError, type Command, type Outcome } from '../lib/command.ts';
import {
  bundleDir,
  formatBundleError,
  listBundles,
  loadBundle,
  PART_FILES,
} from '../lib/bundle.ts';
import type { Issue } from '../lib/issues.ts';
import { contentRoot } from '../lib/paths.ts';

/** The item kinds every new policy declares; finer content types are added later, as data. */
export const BASE_CONTENT_TYPES = ['text', 'audio', 'image'] as const;

/** Placeholder evidence bars (contracts/language-bundle.md): the real bar is set, with a
 * rationale, before any move to `auto_with_audit`. */
const PLACEHOLDER_BAR = {
  minAgreement: 0.98,
  minSample: 300,
  maxFalseApprove: 0.01,
  auditWindow: 100,
};
const PLACEHOLDER_IMAGE_BAR = {
  minAgreement: 0.98,
  minSample: 100,
  maxFalseApprove: 0.01,
  auditWindow: 50,
};

const TEMPLATE_FILE = 'licence-audit-template.md';

/** A profile template. The `TODO` key and placeholder values fail the strict profile schema, so
 * `loadBundle` rejects the bundle, and nothing can be packed, until a person fills it in and a
 * native speaker reviews it. */
function profileTemplate(code: string) {
  return {
    TODO: 'Fill in every field (data-model.md LanguageProfile), have a native speaker review it, then delete this key.',
    languageCode: code,
    version: '0.1.0',
    script: 'TODO: ISO 15924 code, e.g. Latn',
    direction: 'TODO: ltr or rtl',
    segmentation: 'TODO: space, none or custom',
    dimensions: [],
    inputEquivalences: [],
    speech: { stripDimensions: [], maxWordEditRatio: 0.34, defaultAcceptThreshold: 0.6 },
    reviewBaseline: 'TODO: the standard variety reviewers work against',
    screenReaderLang: code,
  };
}

export type AddOptions = {
  contentRoot: string;
  /** Where `<code>/licence-audit.md` is written. */
  docsRoot: string;
  /** Where the licence-audit template is read from. */
  templatesRoot: string;
  code: string;
  synthetic: boolean;
  now?: () => Date;
  actor?: string;
};

export function addLanguage(opts: AddOptions): Outcome {
  const { code } = opts;
  const err = (c: string, message: string): Outcome => failed(c, message);
  if (!languageCodeSchema.safeParse(code).success) {
    return err('INVALID_LANGUAGE_CODE', `${JSON.stringify(code)} is not a valid BCP 47 tag`);
  }
  const synthetic = isSyntheticLanguageCode(code);
  if (synthetic && !opts.synthetic) {
    return err(
      'SYNTHETIC_FLAG_REQUIRED',
      `${code} is in the range reserved for synthetic test languages; pass --synthetic`,
    );
  }
  if (!synthetic && opts.synthetic) {
    return err(
      'SYNTHETIC_CODE_REQUIRED',
      'synthetic languages use a code in the reserved synthetic range (zz-*)',
    );
  }
  const dir = bundleDir(opts.contentRoot, code);
  if (existsSync(dir)) return err('LANGUAGE_EXISTS', `${dir} already exists`);
  const doc = path.join(opts.docsRoot, code, 'licence-audit.md');
  if (existsSync(doc)) return err('LANGUAGE_EXISTS', `${doc} already exists`);
  const templateFile = path.join(opts.templatesRoot, TEMPLATE_FILE);
  if (!existsSync(templateFile)) return err('TEMPLATE_MISSING', templateFile);

  const at = (opts.now ?? (() => new Date()))()
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z');
  const entry = (kind: string) => ({
    mode: 'shadow' as const,
    threshold: 0.9,
    bar: { ...(kind === 'image' ? PLACEHOLDER_IMAGE_BAR : PLACEHOLDER_BAR) },
  });
  const policy: ApprovalPolicy = approvalPolicySchema.parse({
    languageCode: code,
    policyId: `${code}.approval`,
    version: 1,
    contentTypes: Object.fromEntries(BASE_CONTENT_TYPES.map((k) => [k, entry(k)])),
  });
  const log: PolicyChange[] = policyChangelogSchema.parse(
    BASE_CONTENT_TYPES.map((k) => ({
      changeId: `${code}.created.${k}`,
      at,
      policyVersion: 1,
      contentType: k,
      from: null,
      to: 'shadow',
      entry: entry(k),
      reason: 'created',
      rationale:
        'New language: shadow for every content type (constitution v2.0.0). The bar values are placeholders until the first move to auto_with_audit.',
      evidence: null,
      actor: opts.actor ?? 'maintainer',
    })),
  );

  const parts: Record<string, unknown> = {
    [PART_FILES.profile]: profileTemplate(code),
    [PART_FILES.approvalPolicy]: policy,
    [PART_FILES.policyChangelog]: log,
    [PART_FILES.validators]: { validators: [] },
    [PART_FILES.resources]: { resources: [] },
    [PART_FILES.speech]: { languageCode: code, source: 'none', locale: null, onDeviceOnly: true },
    [PART_FILES.aiRouting]: { languageCode: code, tasks: {} },
    // No text-to-speech until R-13 picks a provider for the language (T234): no audio.
    [PART_FILES.tts]: { languageCode: code, provider: TTS_NO_PROVIDER },
  };
  // Written to a staging directory and renamed, so a failure leaves no half-made bundle.
  const staging = path.join(path.dirname(dir), `.staging-${code}-${randomUUID()}`);
  mkdirSync(staging, { recursive: true });
  try {
    for (const [file, value] of Object.entries(parts)) {
      writeFileSync(path.join(staging, file), JSON.stringify(value, null, 2) + '\n');
    }
    renameSync(staging, dir);
  } catch (e) {
    rmSync(staging, { recursive: true, force: true });
    throw e;
  }
  mkdirSync(path.dirname(doc), { recursive: true });
  writeFileSync(doc, readFileSync(templateFile, 'utf8').replaceAll('{{languageCode}}', code));
  return {
    ok: true,
    data: { bundle: dir, licenceAudit: doc, next: 'docs/languages/adding-a-language.md' },
    errors: [],
    warnings: [],
  };
}

export type LanguagesExport = {
  languages: Record<
    string,
    {
      speech: Record<string, unknown>;
      aiRouting: Record<string, { provider: string; model: string }>;
    }
  >;
};

/** The backend's view of every bundle: speech routing and AI routing overrides only. */
export function exportLanguages(root: string): { value?: LanguagesExport; errors: Issue[] } {
  const errors: Issue[] = [];
  const languages: LanguagesExport['languages'] = {};
  for (const code of listBundles(root)) {
    if (code.startsWith('.')) continue;
    const r = loadBundle(root, code);
    if (!r.ok) {
      for (const e of r.error) errors.push({ code: e.code, message: formatBundleError(e) });
      continue;
    }
    const { source, locale, onDeviceOnly } = r.value.speech;
    languages[code] = {
      speech: {
        source,
        ...(locale ? { locale } : {}),
        ...(onDeviceOnly !== undefined ? { onDeviceOnly } : {}),
      },
      aiRouting: r.value.aiRouting?.tasks ?? {},
    };
  }
  return errors.length ? { errors } : { value: { languages }, errors };
}

export const EXPORT_FILE = 'backend/supabase/functions/_shared/languages.generated.json';

const serialise = (v: LanguagesExport) => JSON.stringify(v, null, 2) + '\n';

export const languageAddCommand: Command = {
  name: 'language add',
  summary: 'Scaffold a language bundle with safe defaults (shadow everywhere, nothing enabled).',
  usage: 'soro language add <code> [--synthetic] [--content <dir>] [--docs <dir>]',
  options: {
    synthetic: { type: 'boolean', default: false },
    content: { type: 'string' },
    docs: { type: 'string' },
  },
  positionals: ['code'],
  async run(values, ctx) {
    if (typeof values.code !== 'string') throw new UsageError('a language code is required');
    const templatesRoot = path.join(ctx.repoRoot, 'docs/languages');
    return addLanguage({
      contentRoot: contentRoot(values, ctx),
      docsRoot: typeof values.docs === 'string' ? path.resolve(values.docs) : templatesRoot,
      templatesRoot,
      code: values.code,
      synthetic: values.synthetic === true,
    });
  },
};

export const languageExportCommand: Command = {
  name: 'language export',
  summary: `Write ${EXPORT_FILE} from every bundle; --check fails if it is out of date.`,
  usage: 'soro language export [--check] [--content <dir>] [--out <file>]',
  options: {
    check: { type: 'boolean', default: false },
    content: { type: 'string' },
    out: { type: 'string' },
  },
  async run(values, ctx) {
    const { value, errors } = exportLanguages(contentRoot(values, ctx));
    if (!value) return { ok: false, errors, warnings: [] };
    const file =
      typeof values.out === 'string'
        ? path.resolve(values.out)
        : path.join(ctx.repoRoot, EXPORT_FILE);
    const expected = serialise(value);
    if (values.check === true) {
      const actual = existsSync(file) ? readFileSync(file, 'utf8') : undefined;
      return actual === expected
        ? { ok: true, data: { file, upToDate: true }, errors: [], warnings: [] }
        : failed('EXPORT_OUT_OF_DATE', `${file} is out of date; run pnpm soro language export`);
    }
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, expected);
    return {
      ok: true,
      data: { file, languages: Object.keys(value.languages) },
      errors: [],
      warnings: [],
    };
  },
};
