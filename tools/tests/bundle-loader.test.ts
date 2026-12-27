// T162 (TDD): `loadBundle(contentRoot, languageCode)` (contracts/language-bundle.md; FR-065 to
// FR-067; constitution Principles I and II). Runs against temporary bundles `zz-alpha` and
// `zz-beta`, so it names no real language.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadBundle } from '../src/lib/bundle.ts';
import { registryOf } from '../src/validators/registry.ts';
import {
  autoEntry,
  createdEntries,
  defaultParts,
  evidence,
  repoRoot,
  shadowEntry,
  tempContentRoot,
  writeBundle,
} from './helpers/bundle.ts';
import { findLanguageLiterals } from './helpers/language-literals.ts';

const registry = registryOf({ stub: { testOnly: true }, real: { testOnly: false } });
const load = (root: string, code: string, opts: { requireProfile?: boolean } = {}) =>
  loadBundle(root, code, { registry, ttsProviders: ['p1', 'p2'], ...opts });
const codes = (r: ReturnType<typeof load>) => (r.ok ? [] : r.error.map((e) => e.code));

const validator = (over: Record<string, unknown> = {}) => ({
  id: 'v1',
  adapter: 'real',
  contentTypes: ['text'],
  weight: 1,
  ...over,
});

/** Parts for a bundle whose `text` entry moved to auto_with_audit at version 2. */
function autoParts(code: string, validators: unknown[]) {
  const p = defaultParts(code);
  return {
    approvalPolicy: {
      ...p.approvalPolicy,
      version: 2,
      contentTypes: { ...p.approvalPolicy.contentTypes, text: autoEntry() },
    },
    policyChangelog: [
      ...createdEntries(),
      {
        changeId: 'move-text',
        at: '2026-12-01T12:00:00Z',
        policyVersion: 2,
        contentType: 'text',
        from: 'shadow',
        to: 'auto_with_audit',
        entry: autoEntry(),
        reason: 'manual',
        rationale: 'Shadow evidence met the bar.',
        evidence: evidence(),
        actor: 'maintainer',
      },
    ],
    validators: { validators },
  };
}

describe('loadBundle', () => {
  it.each(['zz-alpha', 'zz-beta'])('loads every part of %s', (code) => {
    const root = tempContentRoot();
    writeBundle(root, code, {
      validators: { validators: [validator()] },
      resources: { resources: [] },
      speech: { languageCode: code, source: 'platform', locale: 'xx', onDeviceOnly: true },
      aiRouting: { languageCode: code, tasks: { 'draft.sentence': { provider: 'p', model: 'm' } } },
    });
    const r = load(root, code);
    expect(r.ok && r.value.speech.source).toBe('platform');
    if (!r.ok) throw new Error(JSON.stringify(r.error));
    expect(r.value.languageCode).toBe(code);
    expect(r.value.profile?.languageCode).toBe(code);
    expect(r.value.validators.validators.map((v) => v.id)).toEqual(['v1']);
    expect(r.value.aiRouting?.tasks['draft.sentence']?.model).toBe('m');
  });

  it('gives the defaults for absent optional parts (FR-066)', () => {
    const root = tempContentRoot();
    writeBundle(root, 'zz-alpha');
    const r = load(root, 'zz-alpha');
    if (!r.ok) throw new Error(JSON.stringify(r.error));
    expect(r.value.validators).toEqual({ validators: [] });
    expect(r.value.resources).toEqual({ resources: [] });
    expect(r.value.speech).toEqual({ languageCode: 'zz-alpha', source: 'none' });
    expect(r.value.aiRouting).toBeUndefined();
  });

  it('two bundles load independently', () => {
    const root = tempContentRoot();
    writeBundle(root, 'zz-alpha');
    writeBundle(root, 'zz-beta', { speech: { languageCode: 'zz-beta', source: 'gatewayVerify' } });
    const a = load(root, 'zz-alpha');
    const b = load(root, 'zz-beta');
    expect(a.ok && a.value.speech.source).toBe('none');
    expect(b.ok && b.value.speech.source).toBe('gatewayVerify');
  });

  describe('fails closed with typed errors', () => {
    it('when the bundle does not exist', () => {
      expect(codes(load(tempContentRoot(), 'zz-alpha'))).toEqual(['BUNDLE_NOT_FOUND']);
    });

    it('when approval-policy.json is missing', () => {
      const root = tempContentRoot();
      writeBundle(root, 'zz-alpha', { approvalPolicy: null });
      expect(codes(load(root, 'zz-alpha'))).toContain('APPROVAL_POLICY_MISSING');
    });

    it('when policy-changelog.json is missing', () => {
      const root = tempContentRoot();
      writeBundle(root, 'zz-alpha', { policyChangelog: null });
      expect(codes(load(root, 'zz-alpha'))).toContain('CHANGELOG_MISSING');
    });

    it('when a target language has no profile', () => {
      const root = tempContentRoot();
      writeBundle(root, 'zz-alpha', { profile: null });
      expect(codes(load(root, 'zz-alpha', { requireProfile: true }))).toEqual(['PROFILE_MISSING']);
      // A bundle used only for its approval files may have no profile.
      expect(load(root, 'zz-alpha').ok).toBe(true);
    });

    it('when a part is invalid, or not JSON', () => {
      const root = tempContentRoot();
      writeBundle(root, 'zz-alpha', { speech: { languageCode: 'zz-alpha', source: 'cloud' } });
      const r = load(root, 'zz-alpha');
      expect(codes(r)).toEqual(['PART_INVALID']);
      expect(!r.ok && r.error[0]?.part).toBe('speech.json');
      writeBundle(root, 'zz-beta', { profile: { ...defaultParts('zz-beta').profile, script: '' } });
      expect(codes(load(root, 'zz-beta'))).toEqual(['PART_INVALID']);
    });

    it('when the directory name differs from languageCode', () => {
      const root = tempContentRoot();
      const beta = defaultParts('zz-beta');
      writeBundle(root, 'zz-alpha', { profile: beta.profile, approvalPolicy: beta.approvalPolicy });
      const r = load(root, 'zz-alpha');
      expect(codes(r)).toEqual(['DIRECTORY_MISMATCH', 'DIRECTORY_MISMATCH']);
      expect(!r.ok && r.error.map((e) => e.part)).toEqual(['profile.json', 'approval-policy.json']);
    });

    it('when a validator names an unregistered adapter', () => {
      const root = tempContentRoot();
      writeBundle(root, 'zz-alpha', {
        validators: { validators: [validator({ adapter: 'nope' })] },
      });
      expect(codes(load(root, 'zz-alpha'))).toEqual(['UNKNOWN_ADAPTER']);
    });

    it('when auto_with_audit is declared for a kind that has no validators', () => {
      const root = tempContentRoot();
      writeBundle(root, 'zz-alpha', autoParts('zz-alpha', []));
      expect(codes(load(root, 'zz-alpha'))).toEqual(['AUTO_WITHOUT_VALIDATORS']);
    });

    it('when the only validator for that kind is informational, or for another kind', () => {
      const root = tempContentRoot();
      writeBundle(
        root,
        'zz-alpha',
        autoParts('zz-alpha', [
          validator({ informational: true, weight: 0 }),
          validator({ id: 'v2', contentTypes: ['audio'] }),
          // `text.word` validators do not apply to plain `text` (prefix matching only adds).
          validator({ id: 'v3', contentTypes: ['text.word'] }),
        ]),
      );
      expect(codes(load(root, 'zz-alpha'))).toEqual(['AUTO_WITHOUT_VALIDATORS']);
    });

    it('accepts auto_with_audit when a scoring validator applies by prefix', () => {
      const root = tempContentRoot();
      writeBundle(root, 'zz-alpha', autoParts('zz-alpha', [validator()]));
      expect(codes(load(root, 'zz-alpha'))).toEqual([]);
    });

    it('when the policy version does not match the change log', () => {
      const root = tempContentRoot();
      const p = defaultParts('zz-alpha');
      writeBundle(root, 'zz-alpha', { approvalPolicy: { ...p.approvalPolicy, version: 2 } });
      expect(codes(load(root, 'zz-alpha'))).toEqual(['POLICY_VERSION_MISMATCH']);
    });

    it('when the policy entries differ from what the change log rebuilds', () => {
      const root = tempContentRoot();
      const p = defaultParts('zz-alpha');
      const contentTypes = {
        ...p.approvalPolicy.contentTypes,
        text: { ...shadowEntry(), mode: 'human' },
      };
      writeBundle(root, 'zz-alpha', { approvalPolicy: { ...p.approvalPolicy, contentTypes } });
      expect(codes(load(root, 'zz-alpha'))).toEqual(['POLICY_VERSION_MISMATCH']);
    });

    it('when the change log skips a version or misstates a previous mode', () => {
      const root = tempContentRoot();
      const p = autoParts('zz-alpha', [validator()]);
      const skip = p.policyChangelog.map((c) =>
        c.changeId === 'move-text' ? { ...c, policyVersion: 3 } : c,
      );
      writeBundle(root, 'zz-alpha', {
        ...p,
        policyChangelog: skip,
        approvalPolicy: { ...p.approvalPolicy, version: 3 },
      });
      expect(codes(load(root, 'zz-alpha'))).toEqual(['POLICY_HISTORY_INVALID']);
      const wrongFrom = p.policyChangelog.map((c) =>
        c.changeId === 'move-text' ? { ...c, from: 'human' } : c,
      );
      writeBundle(root, 'zz-beta', {
        ...autoParts('zz-beta', [validator()]),
        policyChangelog: wrongFrom,
      });
      expect(codes(load(root, 'zz-beta'))).toContain('POLICY_HISTORY_INVALID');
    });
  });

  describe('tts.json (T244)', () => {
    const tts = (code: string, over: Record<string, unknown> = {}) => ({
      languageCode: code,
      provider: 'p1',
      model: 'm1',
      voices: [{ key: 'a', character: 'A', role: 'r', voiceId: 'v1', design: 'd', style: null }],
      speakingRate: 1,
      sampleRateHz: 24000,
      phoneticInput: { supported: false, formats: [] },
      g2p: null,
      ...over,
    });

    it('loads the voice settings', () => {
      const root = tempContentRoot();
      writeBundle(root, 'zz-alpha', { tts: tts('zz-alpha') });
      const r = load(root, 'zz-alpha');
      if (!r.ok) throw new Error(JSON.stringify(r.error));
      expect(r.value.tts).toMatchObject({ provider: 'p1', voices: [{ key: 'a', voiceId: 'v1' }] });
    });

    it('defaults to provider "none" when absent', () => {
      const root = tempContentRoot();
      writeBundle(root, 'zz-alpha');
      const r = load(root, 'zz-alpha');
      expect(r.ok && r.value.tts).toEqual({ languageCode: 'zz-alpha', provider: 'none' });
    });

    it('fails closed on an unregistered provider, an invalid file or another language', () => {
      const root = tempContentRoot();
      writeBundle(root, 'zz-alpha', { tts: tts('zz-alpha', { provider: 'p9' }) });
      expect(codes(load(root, 'zz-alpha'))).toEqual(['UNKNOWN_TTS_PROVIDER']);
      writeBundle(root, 'zz-beta', { tts: tts('zz-beta', { speakingRate: -1 }) });
      expect(codes(load(root, 'zz-beta'))).toEqual(['PART_INVALID']);
      writeBundle(root, 'zz-gamma', { tts: tts('zz-alpha') });
      expect(codes(load(root, 'zz-gamma'))).toContain('DIRECTORY_MISMATCH');
    });

    it('the real bundles load with the registered providers', () => {
      for (const code of ['yo', 'zz-synthetic']) {
        const r = loadBundle(path.join(repoRoot, 'content'), code);
        if (!r.ok) throw new Error(JSON.stringify(r.error));
      }
    });
  });

  it('reconstructs the policy history from the change log', () => {
    const root = tempContentRoot();
    writeBundle(root, 'zz-alpha', autoParts('zz-alpha', [validator()]));
    const r = load(root, 'zz-alpha');
    if (!r.ok) throw new Error(JSON.stringify(r.error));
    const { history } = r.value;
    expect(history.languageCode).toBe('zz-alpha');
    expect(history.policyId).toBe('zz-alpha.approval');
    expect(history.versions.map((v) => [v.version, v.from])).toEqual([
      [1, '2026-11-28T12:00:00Z'],
      [2, '2026-12-01T12:00:00Z'],
    ]);
    expect(history.versions[0]!.contentTypes.text!.mode).toBe('shadow');
    expect(history.versions[1]!.contentTypes.text!.mode).toBe('auto_with_audit');
    expect(history.versions[1]!.contentTypes.audio!.mode).toBe('shadow');
  });

  it('contains no language-code literal (Principle I)', () => {
    const src = readFileSync(path.join(repoRoot, 'tools/src/lib/bundle.ts'), 'utf8');
    expect(findLanguageLiterals(src)).toEqual([]);
  });
});
