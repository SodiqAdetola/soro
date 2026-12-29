// T040: locale lint (missing keys, invalid ICU, argument mismatches) and the RTL pseudo-locale (T041).
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  INTERFACE_LOCALE_DIRS,
  lintLocales,
  localesLintCommand,
  messageArguments,
  pseudoRtl,
  writePseudoLocale,
} from '../src/commands/locales-lint.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** The locale config every locales directory has (T165; decided 2026-11-29): the reference
 * locale, the supported locales and the RTL pseudo-locale are data. By default every locale the
 * test writes is supported. */
const configFor = (files: Record<string, unknown>) => ({
  reference: 'en',
  supported: [...new Set(['en', ...Object.keys(files).map((f) => f.split('/')[0]!), 'qps-rtl'])],
  pseudoRtl: 'qps-rtl',
});

function locales(files: Record<string, Record<string, unknown>>, config?: unknown): string {
  config = config === undefined ? configFor(files) : config;
  const dir = mkdtempSync(path.join(tmpdir(), 'soro-locales-'));
  if (config !== null) writeFileSync(path.join(dir, 'locales.json'), JSON.stringify(config));
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), JSON.stringify(content, null, 2) + '\n');
  }
  return dir;
}
const codes = (dir: string) => lintLocales(dir).errors.map((e) => e.code);

const en = {
  title: 'Settings',
  lessons: '{count, plural, one {# lesson} other {# lessons}}',
  nested: { hi: 'Hello {name}' },
};

describe('locales lint', () => {
  it('fails without a valid locales.json, and uses its reference locale', () => {
    expect(codes(locales({ 'en/a.json': en }, null))).toEqual(['LOCALE_CONFIG_INVALID']);
    expect(codes(locales({ 'en/a.json': en }, { reference: 'en' }))).toEqual([
      'LOCALE_CONFIG_INVALID',
    ]);
    // With `fr` as the reference, an `en` missing a key is the problem.
    const dir = locales(
      { 'fr/a.json': en, 'en/a.json': { title: 'x', nested: { hi: 'Hello {name}' } } },
      { reference: 'fr', supported: ['fr', 'en'] },
    );
    expect(codes(dir)).toEqual(['LOCALE_KEY_MISSING']);
  });

  it('requires `supported` to list the reference and the pseudo-locale', () => {
    const files = { 'en/a.json': en };
    for (const bad of [
      { reference: 'en', pseudoRtl: 'qps-rtl' },
      { reference: 'en', supported: 'en' },
      { reference: 'en', supported: ['fr'] },
      { reference: 'en', supported: ['en'], pseudoRtl: 'qps-rtl' },
    ]) {
      expect(codes(locales(files, bad))).toEqual(['LOCALE_CONFIG_INVALID']);
    }
    expect(codes(locales(files, { reference: 'en', supported: ['en'] }))).toEqual([]);
  });

  it('reports a locale directory that is not supported, and a supported locale with none', () => {
    const files = { 'en/a.json': en, 'fr/a.json': en };
    expect(codes(locales(files, { reference: 'en', supported: ['en'] }))).toEqual([
      'LOCALE_NOT_SUPPORTED',
    ]);
    expect(
      codes(locales({ 'en/a.json': en }, { reference: 'en', supported: ['en', 'fr'] })),
    ).toEqual(['LOCALE_MISSING']);
  });

  it('passes for valid, complete locales', () => {
    expect(
      codes(
        locales({
          'en/a.json': en,
          'fr/a.json': {
            title: 'R\u00E9glages',
            lessons: '{count, plural, one {# le\u00E7on} other {# le\u00E7ons}}',
            nested: { hi: 'Bonjour {name}' },
          },
        }),
      ),
    ).toEqual([]);
  });

  it('reports a missing key and a missing file', () => {
    expect(
      codes(
        locales({
          'en/a.json': en,
          'fr/a.json': { title: 'x', lessons: '{count, plural, other {#}}' },
        }),
      ),
    ).toEqual(['LOCALE_KEY_MISSING']);
    expect(codes(locales({ 'en/a.json': en, 'en/b.json': { x: 'y' }, 'fr/a.json': en }))).toEqual([
      'LOCALE_FILE_MISSING',
    ]);
  });

  it('reports a key the reference locale does not have', () => {
    expect(codes(locales({ 'en/a.json': en, 'fr/a.json': { ...en, extra: 'x' } }))).toEqual([
      'LOCALE_KEY_EXTRA',
    ]);
  });

  it('reports invalid ICU syntax in any locale, including en', () => {
    expect(codes(locales({ 'en/a.json': { ...en, title: 'Unclosed {name' } }))).toEqual([
      'ICU_INVALID',
    ]);
    expect(
      codes(
        locales({ 'en/a.json': en, 'fr/a.json': { ...en, lessons: '{count, plural, one {#}' } }),
      ),
    ).toContain('ICU_INVALID');
  });

  it('reports a translation that uses different arguments', () => {
    expect(
      codes(locales({ 'en/a.json': en, 'fr/a.json': { ...en, nested: { hi: 'Bonjour {nom}' } } })),
    ).toEqual(['ICU_ARGS_MISMATCH']);
  });

  it('requires the reference locale', () => {
    expect(codes(locales({ 'fr/a.json': en }))).toEqual(['LOCALE_MISSING']);
  });

  it('detects an out-of-date pseudo-locale, and passes once it is regenerated', () => {
    const dir = locales({ 'en/a.json': en, 'qps-rtl/a.json': en });
    expect(codes(dir)).toEqual(['PSEUDO_OUT_OF_DATE']);
    writePseudoLocale(dir);
    expect(codes(dir)).toEqual([]);
  });

  it('the committed frontend locales pass', () => {
    expect(lintLocales(path.join(repoRoot, 'frontend/locales')).errors).toEqual([]);
  });

  it('the committed console locales pass (spec 002 T013)', () => {
    expect(lintLocales(path.join(repoRoot, 'console/locales')).errors).toEqual([]);
  });

  it('with no --dir, lints the learner app and the console, naming the directory of each issue', async () => {
    const ok = await localesLintCommand.run({}, { repoRoot } as never);
    expect(ok.errors).toEqual([]);
    expect(Object.keys((ok.data as { dirs: object }).dirs)).toEqual([...INTERFACE_LOCALE_DIRS]);
    expect(INTERFACE_LOCALE_DIRS).toEqual(['frontend/locales', 'console/locales']);
    // A broken console locale fails the default run.
    const root = mkdtempSync(path.join(tmpdir(), 'soro-locales-root-'));
    for (const d of INTERFACE_LOCALE_DIRS) {
      const dir = path.join(root, d);
      mkdirSync(path.join(dir, 'en'), { recursive: true });
      writeFileSync(
        path.join(dir, 'locales.json'),
        JSON.stringify({ reference: 'en', supported: ['en'] }),
      );
      writeFileSync(
        path.join(dir, 'en/a.json'),
        JSON.stringify(d.startsWith('console') ? { bad: '{x' } : en),
      );
    }
    const r = await localesLintCommand.run({}, { repoRoot: root } as never);
    expect(r.ok).toBe(false);
    expect(r.errors).toEqual([
      expect.objectContaining({ code: 'ICU_INVALID', path: 'console/locales/en/a.json' }),
    ]);
  });
});

describe('messageArguments', () => {
  it('collects arguments from nested plural, select and tags', () => {
    expect(
      messageArguments('{n, plural, one {<b>{who}</b>} other {{g, select, a {x} other {y}}}}'),
    ).toEqual(['b', 'g', 'n', 'who']);
  });
});

describe('pseudoRtl (T041)', () => {
  const RLO = String.fromCharCode(0x202e);
  const PDF = String.fromCharCode(0x202c);

  it('wraps literal text and keeps ICU arguments intact', () => {
    expect(pseudoRtl('Hello {name}')).toBe(`${RLO}Hello ${PDF}{name}`);
    expect(pseudoRtl('{count, plural, one {# lesson} other {# lessons}}')).toBe(
      `{count,plural,one{#${RLO} lesson${PDF}} other{#${RLO} lessons${PDF}}}`,
    );
  });

  it('produces messages with the same arguments', () => {
    const m = '{a} and {b, select, x {X} other {Y}}';
    expect(messageArguments(pseudoRtl(m))).toEqual(messageArguments(m));
  });
});

describe('backend error messageKeys (contracts/backend-api.md "Error model")', () => {
  it('every backend error code has an English message in errors.backend.*', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(
      path.join(repoRoot, 'backend/supabase/functions/_shared/errors.ts'),
      'utf8',
    );
    const block = /ERROR_CODES = \[([\s\S]*?)\]/.exec(src)![1]!;
    const codes = [...block.matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]);
    const en = JSON.parse(
      readFileSync(path.join(repoRoot, 'frontend/locales/en/errors.json'), 'utf8'),
    );
    expect(codes.length).toBeGreaterThan(5);
    expect(Object.keys(en.backend).sort()).toEqual([...codes].sort());
  });
});
