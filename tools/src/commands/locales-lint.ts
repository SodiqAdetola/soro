// `soro locales lint` and `soro locales pseudo` (T040, T041; constitution Principle V).
//
// lint: every locale has exactly the reference locale's files and keys, every message is valid
// ICU MessageFormat, and every message uses the same arguments as the reference. The RTL
// pseudo-locale must match what `locales pseudo` would generate.
// pseudo: regenerates `qps-rtl` from `en`, wrapping each literal text run in RIGHT-TO-LEFT
// OVERRIDE … POP DIRECTIONAL FORMATTING so that untranslated or mis-laid-out text stands out.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { TYPE, parse, type MessageFormatElement } from '@formatjs/icu-messageformat-parser';
import { printAST } from '@formatjs/icu-messageformat-parser/printer.js';
import type { Command } from '../lib/command.ts';
import type { Issue } from '../lib/issues.ts';

/** `<localesDir>/locales.json` names the reference locale, every supported interface locale and
 * the RTL pseudo-locale, so no code names a locale (T165; constitution Principle I; decided
 * 2026-11-29). The app reads the same file. */
export const LOCALE_CONFIG_FILE = 'locales.json';

export type LocaleConfig = { reference: string; supported: string[]; pseudoRtl?: string };

const isStrings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === 'string' && x.length > 0);

/** The parsed config, or undefined if it is missing or invalid: `supported` must list the
 * reference locale and, when there is one, the pseudo-locale. */
export function readLocaleConfig(localesDir: string): LocaleConfig | undefined {
  try {
    const c = JSON.parse(readFileSync(path.join(localesDir, LOCALE_CONFIG_FILE), 'utf8')) as {
      reference?: unknown;
      supported?: unknown;
      pseudoRtl?: unknown;
    };
    if (typeof c.reference !== 'string' || !isStrings(c.supported)) return undefined;
    if (!c.supported.includes(c.reference)) return undefined;
    if (c.pseudoRtl !== undefined) {
      if (typeof c.pseudoRtl !== 'string' || !c.supported.includes(c.pseudoRtl)) return undefined;
      return { reference: c.reference, supported: c.supported, pseudoRtl: c.pseudoRtl };
    }
    return { reference: c.reference, supported: c.supported };
  } catch {
    return undefined;
  }
}

function localeConfigOrThrow(localesDir: string): LocaleConfig {
  const c = readLocaleConfig(localesDir);
  if (!c) throw new Error(`${LOCALE_CONFIG_FILE} is missing or invalid in ${localesDir}`);
  return c;
}

const RLO = String.fromCharCode(0x202e);
const PDF = String.fromCharCode(0x202c);

type Tree = { [key: string]: string | Tree };
type LocaleFiles = Map<string, Map<string, string>>; // file -> key -> message

export function flattenTree(tree: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(tree)) {
    if (typeof v === 'string') out.set(prefix + k, v);
    else for (const [kk, vv] of flattenTree(v, `${prefix}${k}.`)) out.set(kk, vv);
  }
  return out;
}

function readLocale(dir: string): LocaleFiles {
  const files: LocaleFiles = new Map();
  for (const f of readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()) {
    files.set(f, flattenTree(JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as Tree));
  }
  return files;
}

/** The argument names a message uses, sorted. Throws if the message is not valid ICU. */
export function messageArguments(message: string): string[] {
  const names = new Set<string>();
  const walk = (els: MessageFormatElement[]) => {
    for (const el of els) {
      if (el.type === TYPE.literal || el.type === TYPE.pound) continue;
      names.add(el.value);
      if (el.type === TYPE.plural || el.type === TYPE.select) {
        for (const opt of Object.values(el.options)) walk(opt.value);
      }
      if (el.type === TYPE.tag) walk(el.children);
    }
  };
  walk(parse(message));
  return [...names].sort();
}

/** The RTL pseudo-translation of one ICU message. */
export function pseudoRtl(message: string): string {
  const wrap = (els: MessageFormatElement[]): MessageFormatElement[] =>
    els.map((el) => {
      if (el.type === TYPE.literal && el.value.trim())
        return { ...el, value: `${RLO}${el.value}${PDF}` };
      if (el.type === TYPE.plural || el.type === TYPE.select) {
        const options = Object.fromEntries(
          Object.entries(el.options).map(([k, opt]) => [k, { ...opt, value: wrap(opt.value) }]),
        );
        return { ...el, options } as MessageFormatElement;
      }
      if (el.type === TYPE.tag) return { ...el, children: wrap(el.children) };
      return el;
    });
  return printAST(wrap(parse(message)));
}

function pseudoTree(tree: Tree): Tree {
  return Object.fromEntries(
    Object.entries(tree).map(([k, v]) => [k, typeof v === 'string' ? pseudoRtl(v) : pseudoTree(v)]),
  );
}

export function lintLocales(localesDir: string): { errors: Issue[]; locales: string[] } {
  const errors: Issue[] = [];
  const locales = readdirSync(localesDir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
  const config = readLocaleConfig(localesDir);
  if (!config) {
    return { errors: [{ code: 'LOCALE_CONFIG_INVALID', path: LOCALE_CONFIG_FILE }], locales };
  }
  const { reference: REFERENCE_LOCALE, pseudoRtl: PSEUDO_RTL_LOCALE, supported } = config;
  if (!locales.includes(REFERENCE_LOCALE)) {
    return { errors: [{ code: 'LOCALE_MISSING', path: REFERENCE_LOCALE }], locales };
  }
  // Every locale directory is supported, and every supported locale has one (the pseudo-locale
  // is generated, so it may be absent).
  for (const l of locales) {
    if (!supported.includes(l)) errors.push({ code: 'LOCALE_NOT_SUPPORTED', path: l });
  }
  for (const l of supported) {
    if (l !== PSEUDO_RTL_LOCALE && !locales.includes(l)) {
      errors.push({ code: 'LOCALE_MISSING', path: l });
    }
  }
  if (errors.length) return { errors, locales };
  const reference = readLocale(path.join(localesDir, REFERENCE_LOCALE));
  const referenceArgs = new Map<string, string[]>();

  for (const locale of locales) {
    let files: LocaleFiles;
    try {
      files = readLocale(path.join(localesDir, locale));
    } catch (e) {
      errors.push({ code: 'LOCALE_FILE_INVALID', path: locale, message: (e as Error).message });
      continue;
    }
    for (const [file, messages] of files) {
      for (const [key, message] of messages) {
        const where = { path: `${locale}/${file}`, message: key };
        let args: string[];
        try {
          args = messageArguments(message);
        } catch (e) {
          errors.push({
            code: 'ICU_INVALID',
            ...where,
            message: `${key}: ${(e as Error).message}`,
          });
          continue;
        }
        const refKey = `${file}:${key}`;
        if (locale === REFERENCE_LOCALE) referenceArgs.set(refKey, args);
        else if (!reference.get(file)?.has(key))
          errors.push({ code: 'LOCALE_KEY_EXTRA', ...where });
      }
    }
    if (locale === REFERENCE_LOCALE) continue;
    for (const [file, messages] of reference) {
      const theirs = files.get(file);
      if (!theirs) {
        errors.push({ code: 'LOCALE_FILE_MISSING', path: `${locale}/${file}` });
        continue;
      }
      for (const key of messages.keys()) {
        const message = theirs.get(key);
        if (message === undefined) {
          errors.push({ code: 'LOCALE_KEY_MISSING', path: `${locale}/${file}`, message: key });
          continue;
        }
        const expected = referenceArgs.get(`${file}:${key}`);
        try {
          if (expected && messageArguments(message).join() !== expected.join()) {
            errors.push({ code: 'ICU_ARGS_MISMATCH', path: `${locale}/${file}`, message: key });
          }
        } catch {
          // Already reported as ICU_INVALID.
        }
      }
    }
  }

  if (PSEUDO_RTL_LOCALE && locales.includes(PSEUDO_RTL_LOCALE) && !errors.length) {
    for (const file of reference.keys()) {
      const expected = pseudoFile(localesDir, file, REFERENCE_LOCALE);
      const actual = readFileSync(path.join(localesDir, PSEUDO_RTL_LOCALE, file), 'utf8');
      if (actual !== expected) {
        errors.push({
          code: 'PSEUDO_OUT_OF_DATE',
          path: `${PSEUDO_RTL_LOCALE}/${file}`,
          message: 'run `pnpm soro locales pseudo`',
        });
      }
    }
  }
  return { errors, locales };
}

function pseudoFile(localesDir: string, file: string, reference: string): string {
  const tree = JSON.parse(readFileSync(path.join(localesDir, reference, file), 'utf8')) as Tree;
  return JSON.stringify(pseudoTree(tree), null, 2) + '\n';
}

export function writePseudoLocale(localesDir: string): string[] {
  const { reference, pseudoRtl } = localeConfigOrThrow(localesDir);
  if (!pseudoRtl) throw new Error(`${LOCALE_CONFIG_FILE} names no pseudoRtl locale`);
  const out = path.join(localesDir, pseudoRtl);
  mkdirSync(out, { recursive: true });
  const files = readdirSync(path.join(localesDir, reference))
    .filter((f) => f.endsWith('.json'))
    .sort();
  for (const f of files) writeFileSync(path.join(out, f), pseudoFile(localesDir, f, reference));
  return files.map((f) => `${pseudoRtl}/${f}`);
}

/** The interface locale directories linted by default: the learner app's and the review
 * console's (spec 002 T013). */
export const INTERFACE_LOCALE_DIRS = ['frontend/locales', 'console/locales'] as const;

const localesDir = (values: Record<string, unknown>, repoRoot: string) =>
  typeof values.dir === 'string'
    ? path.resolve(values.dir)
    : path.join(repoRoot, INTERFACE_LOCALE_DIRS[0]);

export const localesLintCommand: Command = {
  name: 'locales lint',
  summary:
    'Check locale files: same keys as the reference locale, valid ICU, matching arguments, pseudo-locale up to date. Without --dir, checks the learner app and the review console.',
  usage: 'soro locales lint [--dir <locales dir>]',
  options: { dir: { type: 'string' } },
  async run(values, ctx) {
    if (typeof values.dir === 'string') {
      const dir = path.resolve(values.dir);
      if (!existsSync(dir))
        return { ok: false, errors: [{ code: 'LOCALE_MISSING', path: dir }], warnings: [] };
      const { errors, locales } = lintLocales(dir);
      return { ok: errors.length === 0, data: { locales }, errors, warnings: [] };
    }
    // Each issue's path names its directory, e.g. `console/locales/en/console.json`.
    const errors: Issue[] = [];
    const dirs: Record<string, string[]> = {};
    for (const rel of INTERFACE_LOCALE_DIRS) {
      const dir = path.join(ctx.repoRoot, rel);
      if (!existsSync(dir)) {
        errors.push({ code: 'LOCALE_MISSING', path: rel });
        continue;
      }
      const r = lintLocales(dir);
      dirs[rel] = r.locales;
      errors.push(...r.errors.map((e) => ({ ...e, path: `${rel}/${e.path ?? ''}` })));
    }
    return { ok: errors.length === 0, data: { dirs }, errors, warnings: [] };
  },
};

export const localesPseudoCommand: Command = {
  name: 'locales pseudo',
  summary: 'Regenerate the RTL pseudo-locale from the reference locale (locales.json).',
  usage: 'soro locales pseudo [--dir <locales dir>]',
  options: { dir: { type: 'string' } },
  async run(values, ctx) {
    const files = writePseudoLocale(localesDir(values, ctx.repoRoot));
    return {
      ok: true,
      data: { written: files },
      errors: [],
      warnings: [],
    };
  },
};
