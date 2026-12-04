// T166 (TDD): `soro language add <code> [--synthetic]` and `soro language export [--check]`
// (contracts/tools-cli.md; contracts/language-bundle.md; FR-067; constitution v2.0.0). Every code
// here is synthetic or a made-up tag, so no test names a real course language.
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { main } from '../src/cli.ts';
import { addLanguage, exportLanguages } from '../src/commands/language-add.ts';
import { loadBundle } from '../src/lib/bundle.ts';
import { repoRoot, synthProfile, tempContentRoot, writeBundle } from './helpers/bundle.ts';

const NOW = () => new Date('2026-11-29T12:00:00Z');

function setup() {
  const contentRoot = tempContentRoot();
  const docsRoot = mkdtempSync(path.join(tmpdir(), 'soro-docs-'));
  return { contentRoot, docsRoot, templatesRoot: path.join(repoRoot, 'docs/languages') };
}

const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'));

describe('soro language add', () => {
  it.each([
    ['zz-gamma', true],
    ['qaa', false], // a private-use ISO 639 code, so no real language is named
  ])('scaffolds every bundle part of %s with safe defaults', (code, synthetic) => {
    const s = setup();
    const r = addLanguage({ ...s, code, synthetic, now: NOW });
    expect(r.errors).toEqual([]);
    const dir = path.join(s.contentRoot, 'languages', code);
    expect(readdirSync(dir).sort()).toEqual([
      'ai-routing.json',
      'approval-policy.json',
      'policy-changelog.json',
      'profile.json',
      'resources.json',
      'speech.json',
      'tts.json',
      'validators.json',
    ]);

    // shadow for every kind (constitution v2.0.0), with a `created` change-log entry for each.
    const policy = read(path.join(dir, 'approval-policy.json'));
    expect(policy).toMatchObject({ languageCode: code, policyId: `${code}.approval`, version: 1 });
    expect(Object.keys(policy.contentTypes).sort()).toEqual(['audio', 'image', 'text']);
    for (const e of Object.values(policy.contentTypes) as { mode: string }[]) {
      expect(e.mode).toBe('shadow');
    }
    const log = read(path.join(dir, 'policy-changelog.json'));
    expect(log.map((c: { contentType: string }) => c.contentType).sort()).toEqual([
      'audio',
      'image',
      'text',
    ]);
    for (const c of log) {
      expect(c).toMatchObject({
        reason: 'created',
        from: null,
        to: 'shadow',
        policyVersion: 1,
        at: '2026-11-29T12:00:00Z',
        evidence: null,
      });
    }

    // No validators, no resources, no speech source and no routing overrides.
    expect(read(path.join(dir, 'validators.json'))).toEqual({ validators: [] });
    expect(read(path.join(dir, 'resources.json'))).toEqual({ resources: [] });
    expect(read(path.join(dir, 'speech.json'))).toMatchObject({
      languageCode: code,
      source: 'none',
    });
    expect(read(path.join(dir, 'ai-routing.json'))).toEqual({ languageCode: code, tasks: {} });
    // No text-to-speech provider until R-13 picks one (T234): no audio.
    expect(read(path.join(dir, 'tts.json'))).toEqual({ languageCode: code, provider: 'none' });
  });

  it('writes a profile template that loadBundle rejects until it is filled in', () => {
    const s = setup();
    addLanguage({ ...s, code: 'zz-gamma', synthetic: true, now: NOW });
    const r = loadBundle(s.contentRoot, 'zz-gamma');
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error.map((e) => [e.code, e.part])).toEqual([
      ['PART_INVALID', 'profile.json'],
    ]);

    // Once the profile is real, the scaffolded bundle loads, so the other parts are valid.
    writeFileSync(
      path.join(s.contentRoot, 'languages/zz-gamma/profile.json'),
      JSON.stringify(synthProfile('zz-gamma')),
    );
    const ok = loadBundle(s.contentRoot, 'zz-gamma', { requireProfile: true });
    expect(ok.ok ? [] : ok.error).toEqual([]);
  });

  it('writes docs/languages/<code>/licence-audit.md from the template', () => {
    const s = setup();
    const r = addLanguage({ ...s, code: 'qaa', synthetic: false, now: NOW });
    expect(r.errors).toEqual([]);
    const doc = readFileSync(path.join(s.docsRoot, 'qaa', 'licence-audit.md'), 'utf8');
    expect(doc).toContain('qaa');
    expect(doc).not.toContain('{{');
    expect(doc).toMatch(/R-19/);
  });

  it('refuses an existing code, and changes nothing', () => {
    const s = setup();
    writeBundle(s.contentRoot, 'zz-gamma');
    const before = readFileSync(
      path.join(s.contentRoot, 'languages/zz-gamma/approval-policy.json'),
      'utf8',
    );
    const r = addLanguage({ ...s, code: 'zz-gamma', synthetic: true, now: NOW });
    expect(r.errors.map((e) => e.code)).toEqual(['LANGUAGE_EXISTS']);
    expect(
      readFileSync(path.join(s.contentRoot, 'languages/zz-gamma/approval-policy.json'), 'utf8'),
    ).toBe(before);
  });

  it.each(['', 'Q', 'qaa_x', 'QAA', '123', 'qaa-', 'qaa--x', 'zz-'])(
    'refuses the invalid tag %j',
    (code) => {
      const s = setup();
      const r = addLanguage({ ...s, code, synthetic: code.startsWith('zz'), now: NOW });
      expect(r.errors.map((e) => e.code)).toEqual(['INVALID_LANGUAGE_CODE']);
      expect(existsSync(path.join(s.contentRoot, 'languages'))).toBe(false);
    },
  );

  it('refuses zz-* without --synthetic, and --synthetic without zz-*', () => {
    const s = setup();
    expect(
      addLanguage({ ...s, code: 'zz-gamma', synthetic: false, now: NOW }).errors.map((e) => e.code),
    ).toEqual(['SYNTHETIC_FLAG_REQUIRED']);
    expect(
      addLanguage({ ...s, code: 'qaa', synthetic: true, now: NOW }).errors.map((e) => e.code),
    ).toEqual(['SYNTHETIC_CODE_REQUIRED']);
    expect(existsSync(path.join(s.contentRoot, 'languages'))).toBe(false);
  });

  it('runs through the CLI with a positional code', async () => {
    const s = setup();
    const out: string[] = [];
    const code = await main(
      [
        'language',
        'add',
        'zz-gamma',
        '--synthetic',
        '--content',
        s.contentRoot,
        '--docs',
        s.docsRoot,
        '--json',
      ],
      { repoRoot, env: {}, homeDir: tmpdir() },
      { out: (x) => out.push(x), err: () => {} },
    );
    expect(code).toBe(0);
    expect(JSON.parse(out[0]!).ok).toBe(true);
    expect(existsSync(path.join(s.contentRoot, 'languages/zz-gamma/profile.json'))).toBe(true);
  });
});

describe('soro language export', () => {
  it('writes speech routing and AI routing overrides only, for every bundle, sorted', () => {
    const root = tempContentRoot();
    writeBundle(root, 'zz-beta', {
      speech: {
        languageCode: 'zz-beta',
        source: 'gatewayVerify',
        locale: 'xx',
        onDeviceOnly: false,
      },
      aiRouting: {
        languageCode: 'zz-beta',
        tasks: { 'draft.sentence': { provider: 'p', model: 'm' } },
      },
    });
    writeBundle(root, 'zz-alpha');
    const r = exportLanguages(root);
    expect(r.errors).toEqual([]);
    expect(r.value).toEqual({
      languages: {
        'zz-alpha': { speech: { source: 'none' }, aiRouting: {} },
        'zz-beta': {
          speech: { source: 'gatewayVerify', locale: 'xx', onDeviceOnly: false },
          aiRouting: { 'draft.sentence': { provider: 'p', model: 'm' } },
        },
      },
    });
    expect(Object.keys(r.value!.languages)).toEqual(['zz-alpha', 'zz-beta']);
  });

  it('fails when a bundle is invalid', () => {
    const root = tempContentRoot();
    writeBundle(root, 'zz-alpha', { approvalPolicy: null });
    expect(exportLanguages(root).errors.map((e) => e.code)).toContain('APPROVAL_POLICY_MISSING');
  });

  it('--check fails when the generated file is out of date, and passes once written', async () => {
    const root = tempContentRoot();
    writeBundle(root, 'zz-alpha');
    const outFile = path.join(
      mkdtempSync(path.join(tmpdir(), 'soro-export-')),
      'languages.generated.json',
    );
    const run = (...extra: string[]) =>
      main(
        ['language', 'export', '--content', root, '--out', outFile, ...extra],
        { repoRoot, env: {}, homeDir: tmpdir() },
        { out: () => {}, err: () => {} },
      );
    expect(await run('--check')).toBe(1);
    expect(await run()).toBe(0);
    expect(await run('--check')).toBe(0);
    writeBundle(root, 'zz-alpha', { speech: { languageCode: 'zz-alpha', source: 'platform' } });
    expect(await run('--check')).toBe(1);
  });

  it('the committed export is up to date with the committed bundles', async () => {
    expect(
      await main(
        ['language', 'export', '--check'],
        { repoRoot, env: {}, homeDir: tmpdir() },
        { out: () => {}, err: () => {} },
      ),
    ).toBe(0);
  });
});
