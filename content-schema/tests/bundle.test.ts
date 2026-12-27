// T160 (TDD): the language bundle part schemas (contracts/language-bundle.md; FR-061 to FR-068;
// constitution Principles I, II and IV v2.0.0). Cases run for `yo`, `en` (approval files only)
// and `zz-synthetic`. Every value here is test data, never a real policy decision.
import { describe, expect, it } from 'vitest';
import {
  aiRoutingSchema,
  approvalPolicySchema,
  CONTENT_TYPE_PATTERN,
  contentTypeOf,
  languageBundleSchema,
  policyChangelogSchema,
  policyChangeSchema,
  resourceSchema,
  resourcesFileSchema,
  speechConfigSchema,
  TTS_VOICE_TO_CONFIRM,
  ttsConfigSchema,
  ttsPronunciationOf,
  ttsVoiceFor,
  undeclaredContentTypes,
  validatorsFileSchema,
} from '../src/bundle.ts';
import { clone, messages } from './fixtures.ts';

const LANGS = ['yo', 'en', 'zz-synthetic'] as const;

const bar = () => ({ minAgreement: 0.98, minSample: 300, maxFalseApprove: 0.01, auditWindow: 100 });
const shadow = () => ({ mode: 'shadow', bar: bar() });
const auto = () => ({ mode: 'auto_with_audit', threshold: 0.9, auditRate: 0.1, bar: bar() });

const policy = (languageCode: string, contentTypes: Record<string, unknown> = {}) => ({
  languageCode,
  policyId: `${languageCode}.approval`,
  version: 1,
  contentTypes: { text: shadow(), audio: shadow(), image: shadow(), ...contentTypes },
});

const evidence = () => ({
  reportId: 'report-1',
  window: { from: '2026-10-01T00:00:00Z', to: '2026-11-01T00:00:00Z' },
  threshold: 0.9,
  sampleSize: 400,
  agreement: 0.99,
  falseApproveRate: 0.005,
  perCheck: { orthography: { agreement: 0.99 } },
});

const change = (over: Record<string, unknown> = {}) => ({
  changeId: 'chg-1',
  at: '2026-11-28T12:00:00Z',
  policyVersion: 1,
  contentType: 'text',
  from: null,
  to: 'shadow',
  entry: shadow(),
  reason: 'created',
  rationale: 'Launch policy (constitution v2.0.0).',
  evidence: null,
  actor: 'maintainer',
  ...over,
});

const createdLog = () =>
  ['text', 'audio', 'image'].map((contentType, i) => change({ changeId: `c${i}`, contentType }));

const resource = (over: Record<string, unknown> = {}) => ({
  id: 'corpus-a',
  kind: 'corpus',
  name: 'Test corpus',
  source: 'https://example.org/corpus',
  licence: { id: 'CC-BY-4.0', commercialUse: 'yes', shareAlike: 'no', attribution: 'yes' },
  audit: { status: 'cleared', auditedAt: '2026-11-28T12:00:00Z', auditor: 'auditor', notes: '' },
  allowedUses: ['validation', 'draftingContext'],
  ...over,
});

const pendingResource = () =>
  resource({
    licence: {
      id: 'unknown',
      commercialUse: 'unknown',
      shareAlike: 'unknown',
      attribution: 'unknown',
    },
    audit: { status: 'pending', auditedAt: null, auditor: null, notes: 'R-19' },
    allowedUses: [],
  });

describe.each(LANGS)('approval-policy.json (%s)', (lang) => {
  const parse = (p: unknown) => approvalPolicySchema.safeParse(p);

  it('accepts the launch policy: shadow for every kind', () => {
    const r = parse(policy(lang));
    expect(r.error?.issues ?? []).toEqual([]);
    // threshold defaults to 0.9 (contracts/language-bundle.md).
    expect(r.data?.contentTypes.text?.threshold).toBe(0.9);
  });

  it.each(['auto', 'manual', 'off', 'AUTO_WITH_AUDIT'])(
    'rejects the mode %s (there is no fully automatic mode)',
    (mode) => {
      expect(parse(policy(lang, { text: { ...shadow(), mode } })).success).toBe(false);
    },
  );

  it.each(['human', 'shadow', 'auto_with_audit'])('accepts the mode %s', (mode) => {
    const entry = mode === 'auto_with_audit' ? auto() : { ...shadow(), mode };
    expect(parse(policy(lang, { text: entry })).success).toBe(true);
  });

  it.each([undefined, 0, -0.1, 1.01])('rejects auto_with_audit with auditRate %s', (auditRate) => {
    const entry = { ...auto(), auditRate };
    expect(messages(parse(policy(lang, { text: entry })))).toContain('auditRateRequired');
  });

  it('accepts auditRate 1 (audit every automated approval)', () => {
    expect(parse(policy(lang, { text: { ...auto(), auditRate: 1 } })).success).toBe(true);
  });

  it.each(['Text', 'video', 'text.', 'text..word', 'text.Word', 'text-word', 'word', 'text.1a'])(
    'rejects the content-type key %s',
    (key) => {
      expect(parse(policy(lang, { [key]: shadow() })).success).toBe(false);
    },
  );

  it('accepts finer content types as data only: text, text.word and text.sentence', () => {
    const p = policy(lang, {
      'text.word': shadow(),
      'text.sentence': { ...shadow(), mode: 'human' },
    });
    expect(parse(p).success).toBe(true);
    for (const key of ['text', 'text.word', 'text.sentence', 'audio.word', 'image.photo.small']) {
      expect(CONTENT_TYPE_PATTERN.test(key)).toBe(true);
    }
  });

  it('rejects a threshold outside 0–1 and a bar outside its ranges', () => {
    expect(parse(policy(lang, { text: { ...shadow(), threshold: 1.5 } })).success).toBe(false);
    expect(
      parse(policy(lang, { text: { mode: 'shadow', bar: { ...bar(), minSample: 0 } } })).success,
    ).toBe(false);
    expect(
      parse(policy(lang, { text: { mode: 'shadow', bar: { ...bar(), minAgreement: 2 } } })).success,
    ).toBe(false);
  });

  it('rejects a policy with no content types, or a version below 1', () => {
    expect(parse({ ...policy(lang), contentTypes: {} }).success).toBe(false);
    expect(parse({ ...policy(lang), version: 0 }).success).toBe(false);
  });
});

describe.each(LANGS)('undeclaredContentTypes (%s)', (lang) => {
  const p = () => approvalPolicySchema.parse(policy(lang, { 'text.word': shadow() }));

  it('reports an item whose content type the policy has no entry for', () => {
    const items = [
      { itemId: 'a', kind: 'text' as const },
      { itemId: 'b', kind: 'text' as const, contentType: 'text.word' },
      { itemId: 'c', kind: 'text' as const, contentType: 'text.sentnce' },
    ];
    expect(undeclaredContentTypes(p(), items)).toEqual([
      { itemId: 'c', contentType: 'text.sentnce' },
    ]);
  });

  it('uses the kind when an item declares no content type, with no inheritance', () => {
    const only = approvalPolicySchema.parse({
      ...policy(lang),
      contentTypes: { 'text.word': shadow() },
    });
    expect(contentTypeOf({ kind: 'text' })).toBe('text');
    expect(undeclaredContentTypes(only, [{ itemId: 'a', kind: 'text' }])).toEqual([
      { itemId: 'a', contentType: 'text' },
    ]);
  });
});

describe.each(LANGS)('policy-changelog.json (%s)', (lang) => {
  it('accepts a created entry per kind', () => {
    const r = policyChangelogSchema.safeParse(createdLog());
    expect(r.error?.issues ?? []).toEqual([]);
  });

  it('rejects an entry without a changeId', () => {
    const { changeId: _omit, ...noId } = change();
    expect(policyChangeSchema.safeParse(noId).success).toBe(false);
    expect(policyChangeSchema.safeParse(change({ changeId: '' })).success).toBe(false);
  });

  it('rejects duplicate changeIds and a log that does not start with created', () => {
    expect(policyChangelogSchema.safeParse([change(), change()]).success).toBe(false);
    expect(
      policyChangelogSchema.safeParse([change({ reason: 'manual', from: 'shadow' })]).success,
    ).toBe(false);
    expect(policyChangelogSchema.safeParse([]).success).toBe(false);
  });

  it(`rejects a move to auto_with_audit without evidence (${lang})`, () => {
    const move = change({
      changeId: 'chg-2',
      policyVersion: 2,
      from: 'shadow',
      to: 'auto_with_audit',
      entry: auto(),
      reason: 'manual',
    });
    expect(messages(policyChangeSchema.safeParse(move))).toContain('evidenceRequired');
    expect(policyChangeSchema.safeParse({ ...move, evidence: evidence() }).success).toBe(true);
  });

  it('requires the evidence to record its threshold', () => {
    const { threshold: _omit, ...noThreshold } = evidence();
    const move = change({ to: 'auto_with_audit', entry: auto(), evidence: noThreshold });
    expect(policyChangeSchema.safeParse(move).success).toBe(false);
  });

  it('requires the recorded entry to match the mode moved to', () => {
    expect(messages(policyChangeSchema.safeParse(change({ to: 'human' })))).toContain(
      'entryModeMismatch',
    );
  });

  it('an autoRevert always reverts to shadow', () => {
    const revert = change({
      reason: 'autoRevert',
      from: 'auto_with_audit',
      to: 'human',
      entry: { ...shadow(), mode: 'human' },
    });
    expect(messages(policyChangeSchema.safeParse(revert))).toContain('revertToShadow');
  });

  it('rejects an unknown reason', () => {
    expect(policyChangeSchema.safeParse(change({ reason: 'whim' })).success).toBe(false);
  });
});

describe('validators.json', () => {
  const v = (over: Record<string, unknown> = {}) => ({
    id: 'stubcheck',
    adapter: 'stub',
    contentTypes: ['text'],
    weight: 1,
    ...over,
  });

  it('accepts validators, with defaults for options and resources', () => {
    const r = validatorsFileSchema.safeParse({ validators: [v()] });
    expect(r.error?.issues ?? []).toEqual([]);
    expect(r.data?.validators[0]).toMatchObject({
      options: {},
      resources: [],
      informational: false,
    });
    expect(validatorsFileSchema.safeParse({ validators: [] }).success).toBe(true);
  });

  it('an informational check has weight 0', () => {
    expect(
      messages(validatorsFileSchema.safeParse({ validators: [v({ informational: true })] })),
    ).toContain('informationalWeight');
    expect(
      validatorsFileSchema.safeParse({ validators: [v({ informational: true, weight: 0 })] })
        .success,
    ).toBe(true);
  });

  it('rejects an invalid content type and duplicate validator IDs', () => {
    expect(
      validatorsFileSchema.safeParse({ validators: [v({ contentTypes: ['txt'] })] }).success,
    ).toBe(false);
    expect(validatorsFileSchema.safeParse({ validators: [v(), v()] }).success).toBe(false);
  });
});

describe('resources.json (FR-068)', () => {
  it('accepts a cleared resource with known terms, and a pending one with no uses', () => {
    expect(resourceSchema.safeParse(resource()).error?.issues ?? []).toEqual([]);
    expect(resourceSchema.safeParse(pendingResource()).success).toBe(true);
  });

  it('rejects allowedUses while the audit is not cleared', () => {
    for (const status of ['pending', 'excluded']) {
      const r = {
        ...pendingResource(),
        audit: { ...pendingResource().audit, status },
        allowedUses: ['lookup'],
      };
      expect(messages(resourceSchema.safeParse(r))).toContain('usesNeedClearance');
    }
  });

  it('rejects a cleared resource with unknown licence terms', () => {
    for (const term of ['commercialUse', 'shareAlike', 'attribution']) {
      const r = resource();
      (r.licence as Record<string, string>)[term] = 'unknown';
      expect(messages(resourceSchema.safeParse(r))).toContain('unknownTermsBlockClearance');
    }
  });

  it('rejects draftingContext on a non-commercial or share-alike resource', () => {
    const nc = resource({ licence: { ...resource().licence, commercialUse: 'no' } });
    const sa = resource({ licence: { ...resource().licence, shareAlike: 'yes' } });
    for (const r of [nc, sa]) {
      expect(messages(resourceSchema.safeParse(r))).toContain('noDraftingContext');
      expect(resourceSchema.safeParse({ ...r, allowedUses: ['lookup'] }).success).toBe(true);
    }
  });

  it('rejects an unknown kind, use or status, and duplicate IDs', () => {
    expect(resourceSchema.safeParse(resource({ kind: 'website' })).success).toBe(false);
    expect(resourceSchema.safeParse(resource({ allowedUses: ['training'] })).success).toBe(false);
    expect(
      resourceSchema.safeParse(resource({ audit: { ...resource().audit, status: 'ok' } })).success,
    ).toBe(false);
    expect(resourcesFileSchema.safeParse({ resources: [resource(), resource()] }).success).toBe(
      false,
    );
  });
});

describe.each(LANGS)('speech.json and ai-routing.json (%s)', (lang) => {
  it('accepts every speech source, and rejects others', () => {
    for (const source of ['platform', 'gatewayTranscribe', 'gatewayVerify', 'none']) {
      expect(
        speechConfigSchema.safeParse({
          languageCode: lang,
          source,
          locale: null,
          onDeviceOnly: true,
        }).success,
      ).toBe(true);
    }
    expect(speechConfigSchema.safeParse({ languageCode: lang, source: 'cloud' }).success).toBe(
      false,
    );
  });

  it('accepts per-task routing overrides', () => {
    const r = { languageCode: lang, tasks: { 'draft.sentence': { provider: 'p', model: 'm' } } };
    expect(aiRoutingSchema.safeParse(r).success).toBe(true);
    expect(aiRoutingSchema.safeParse({ ...r, tasks: { x: { provider: 'p' } } }).success).toBe(
      false,
    );
  });
});

describe.each(LANGS)('languageBundleSchema (%s)', (lang) => {
  const bundle = () => ({
    languageCode: lang,
    approvalPolicy: policy(lang),
    policyChangelog: createdLog(),
    validators: { validators: [] },
    resources: { resources: [] },
    speech: { languageCode: lang as string, source: 'none' },
    tts: { languageCode: lang as string, provider: 'none' },
  });

  it('accepts a bundle with approval files only', () => {
    expect(languageBundleSchema.safeParse(bundle()).error?.issues ?? []).toEqual([]);
  });

  it('rejects a languageCode that differs between parts', () => {
    const other: string = lang === 'yo' ? 'zz-other' : 'yo';
    for (const mutate of [
      (b: ReturnType<typeof bundle>) => (b.approvalPolicy.languageCode = other),
      (b: ReturnType<typeof bundle>) => (b.speech.languageCode = other),
      (b: ReturnType<typeof bundle>) => (b.tts.languageCode = other),
      (b: ReturnType<typeof bundle>) =>
        Object.assign(b, { aiRouting: { languageCode: other, tasks: {} } }),
    ]) {
      const b = clone(bundle());
      mutate(b);
      expect(messages(languageBundleSchema.safeParse(b))).toContain('languageCodeMismatch');
    }
  });

  it('rejects a validator that references an unknown resource', () => {
    const b = clone(bundle()) as Record<string, unknown>;
    b.validators = {
      validators: [
        { id: 'v', adapter: 'stub', contentTypes: ['text'], weight: 1, resources: ['nope'] },
      ],
    };
    expect(messages(languageBundleSchema.safeParse(b))).toContain('unknownResource');
  });
});

// T244 (TDD): text-to-speech settings as bundle data (contracts/language-bundle.md "tts.json").
// Amended 2026-12-05 (FR-106): a list of voice characters in place of a single voice name.
describe.each(LANGS)('tts.json (%s)', (lang) => {
  const v = (key: string, over: Record<string, unknown> = {}) => ({
    key,
    character: key.toUpperCase(),
    role: 'test role',
    voiceId: `voice_${key}`,
    design: `docs/audio/voice-characters.md#${key}`,
    style: 'Speak clearly.',
    ...over,
  });
  const tts = (over: Record<string, unknown> = {}) => ({
    languageCode: lang,
    provider: 'p1',
    model: 'm1',
    voices: [v('a'), v('b')],
    sampleRateHz: 24000,
    phoneticInput: { supported: false, formats: [] },
    g2p: null,
    ...over,
  });

  it('accepts voices, with or without g2p, provider settings, rate and pitch', () => {
    expect(ttsConfigSchema.safeParse(tts()).success).toBe(true);
    expect(ttsConfigSchema.safeParse(tts({ g2p: { adapter: 'g1', format: 'ipa' } })).success).toBe(
      true,
    );
    const { g2p: _g, ...noG2p } = tts();
    expect(ttsConfigSchema.safeParse(noG2p).success).toBe(true);
    expect(ttsConfigSchema.safeParse(tts({ providerSettings: { stability: 0.5 } })).success).toBe(
      true,
    );
    expect(ttsConfigSchema.safeParse(tts({ speakingRate: 0.9, pitch: 1 })).success).toBe(true);
    expect(ttsConfigSchema.safeParse(tts({ voices: [v('a', { style: null })] })).success).toBe(
      true,
    );
  });

  it('accepts provider "none" with no other field, and nothing else beside it', () => {
    expect(ttsConfigSchema.safeParse({ languageCode: lang, provider: 'none' }).success).toBe(true);
    expect(
      ttsConfigSchema.safeParse({ languageCode: lang, provider: 'none', model: 'm1' }).success,
    ).toBe(false);
  });

  it('accepts the TO_CONFIRM placeholder voice ID (synthesis refuses it)', () => {
    expect(TTS_VOICE_TO_CONFIRM).toBe('TO_CONFIRM');
    expect(
      ttsConfigSchema.safeParse(tts({ voices: [v('a', { voiceId: 'TO_CONFIRM' })] })).success,
    ).toBe(true);
  });

  it.each([
    ['an unknown field', { extra: 1 }],
    ['a missing model', { model: undefined }],
    ['the retired single voiceName', { voiceName: 'v1' }],
    ['no voices', { voices: [] }],
    ['a duplicate voice key', { voices: [v('a'), v('a', { voiceId: 'voice_x' })] }],
    ['a duplicate voice ID', { voices: [v('a'), v('b', { voiceId: 'voice_a' })] }],
    ['an upper-case voice key', { voices: [v('A')] }],
    ['an empty voice ID', { voices: [v('a', { voiceId: '' })] }],
    ['a voice with no character', { voices: [v('a', { character: undefined })] }],
    ['a voice with an unknown field', { voices: [v('a', { locale: 'en-GB' })] }],
    ['a speaking rate of 0', { speakingRate: 0 }],
    ['a fractional sample rate', { sampleRateHz: 22050.5 }],
    [
      'phonetic input supported with no format',
      { phoneticInput: { supported: true, formats: [] } },
    ],
    ['formats listed but not supported', { phoneticInput: { supported: false, formats: ['ipa'] } }],
    ['a g2p with no format', { g2p: { adapter: 'g1' } }],
  ])('rejects %s', (_name, over) => {
    expect(ttsConfigSchema.safeParse(tts(over)).success).toBe(false);
  });

  it('ttsVoiceFor gives one voice with the shared settings, and nothing descriptive', () => {
    const parsed = ttsConfigSchema.parse(
      tts({ g2p: { adapter: 'g1', format: 'ipa' }, providerSettings: { stability: 0.4 } }),
    );
    expect(ttsVoiceFor(parsed, 'b')).toEqual({
      provider: 'p1',
      model: 'm1',
      voiceId: 'voice_b',
      style: 'Speak clearly.',
      sampleRateHz: 24000,
      phoneticInput: { supported: false, formats: [] },
      providerSettings: { stability: 0.4 },
    });
    expect(ttsVoiceFor(parsed, 'zz')).toBeNull();
    expect(ttsVoiceFor(ttsConfigSchema.parse({ languageCode: lang, provider: 'none' }), 'a')).toBe(
      null,
    );
  });

  // T300 (TDD): per-language pronunciation settings for target-language lesson clips.
  describe('pronunciation (T300)', () => {
    const full = {
      carrierPhrase: 'Lo… {word}.',
      lessonStyle: 'Pronounce every mark exactly as written.',
      languageCode: 'xx-YY',
      temperature: 0.5,
      takes: 3,
    };

    it('accepts every setting, any subset, or none', () => {
      expect(ttsConfigSchema.safeParse(tts({ pronunciation: full })).success).toBe(true);
      expect(ttsConfigSchema.safeParse(tts({ pronunciation: {} })).success).toBe(true);
      expect(
        ttsConfigSchema.safeParse(tts({ pronunciation: { carrierPhrase: '{word}?' } })).success,
      ).toBe(true);
      expect(ttsConfigSchema.safeParse(tts({ pronunciation: { lessonStyle: null } })).success).toBe(
        true,
      );
    });

    it.each([
      ['a carrier phrase with no slot', { carrierPhrase: 'Lo…' }],
      ['a carrier phrase with two slots', { carrierPhrase: '{word} {word}' }],
      ['a carrier phrase that is only the slot', { carrierPhrase: ' {word} ' }],
      ['a carrier phrase not in NFC', { carrierPhrase: 'Lòọ… {word}.' }],
      ['an empty lesson style', { lessonStyle: '' }],
      ['an empty language code', { languageCode: '' }],
      ['a temperature above 2', { temperature: 2.5 }],
      ['a negative temperature', { temperature: -1 }],
      ['no takes', { takes: 0 }],
      ['more than 5 takes', { takes: 6 }],
      ['fractional takes', { takes: 1.5 }],
      ['an unknown setting', { speed: 1 }],
    ])('rejects %s', (_name, p) => {
      expect(ttsConfigSchema.safeParse(tts({ pronunciation: p })).success).toBe(false);
    });

    it('ttsPronunciationOf fills the defaults: temperature 1, one take, nothing else', () => {
      expect(ttsPronunciationOf(ttsConfigSchema.parse(tts()))).toEqual({
        temperature: 1,
        takes: 1,
      });
      expect(ttsPronunciationOf(ttsConfigSchema.parse(tts({ pronunciation: full })))).toEqual(full);
      expect(
        ttsPronunciationOf(ttsConfigSchema.parse(tts({ pronunciation: { lessonStyle: null } }))),
      ).toEqual({ temperature: 1, takes: 1 });
      expect(
        ttsPronunciationOf(ttsConfigSchema.parse({ languageCode: lang, provider: 'none' })),
      ).toBeNull();
    });

    it('ttsVoiceFor gives the temperature and speech language code with the voice', () => {
      const parsed = ttsConfigSchema.parse(tts({ pronunciation: full }));
      expect(ttsVoiceFor(parsed, 'a')).toMatchObject({
        temperature: 0.5,
        speechLanguageCode: 'xx-YY',
      });
      // The carrier phrase, lesson style and takes are how clips are rendered, not voice settings.
      expect(ttsVoiceFor(parsed, 'a')).not.toHaveProperty('lessonStyle');
      expect(ttsVoiceFor(parsed, 'a')).not.toHaveProperty('carrierPhrase');
      const defaults = ttsConfigSchema.parse(tts({ pronunciation: {} }));
      expect(ttsVoiceFor(defaults, 'a')).toMatchObject({ temperature: 1 });
      expect(ttsVoiceFor(defaults, 'a')).not.toHaveProperty('speechLanguageCode');
    });
  });
});
