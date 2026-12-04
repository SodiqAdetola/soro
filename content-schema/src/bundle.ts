// Language bundle parts (contracts/language-bundle.md; data-model.md "LanguageBundle" and
// "ApprovalPolicy and PolicyChange"; FR-061 to FR-068; constitution Principles I, II and IV).
//
// Everything language-specific lives in `content/languages/<languageCode>/`. These schemas
// validate each part; `tools/src/lib/bundle.ts` (`loadBundle`) reads them and fails closed.
// Content types are data: the schema holds no list of finer types, only the pattern.
import { z } from 'zod';
import { idSchema, isoDateTimeSchema, languageCodeSchema, speechSourceSchema } from './common.ts';
import { languageProfileSchema } from './profile.ts';

/** A bare item kind, or a finer dotted type under one (`text.word`, `audio.word`). */
export const CONTENT_TYPE_PATTERN = /^(text|audio|image)(\.[a-z][a-zA-Z0-9]*)*$/;
export const contentTypeSchema = z.string().regex(CONTENT_TYPE_PATTERN, { message: 'contentType' });
export type ContentType = string;

export const approvalModeSchema = z.enum(['human', 'shadow', 'auto_with_audit']);
export type ApprovalMode = z.infer<typeof approvalModeSchema>;

const share = z.number().min(0).max(1);

/** The evidence bar: what Shadow Mode must show before `auto_with_audit`, and what audits must
 * keep showing for it to stay on. */
export const policyBarSchema = z.strictObject({
  minAgreement: share,
  minSample: z.int().min(1),
  maxFalseApprove: share,
  auditWindow: z.int().min(1),
});
export type PolicyBar = z.infer<typeof policyBarSchema>;

export const DEFAULT_THRESHOLD = 0.9;

/** One content type's entry in the policy. `threshold` is the minimum overall validation score
 * for an automated `approve` verdict; it is measured under `shadow` and acted on only under
 * `auto_with_audit`. */
export const policyEntrySchema = z
  .strictObject({
    mode: approvalModeSchema,
    threshold: share.default(DEFAULT_THRESHOLD),
    auditRate: z.number().optional(),
    bar: policyBarSchema,
  })
  .superRefine((e, ctx) => {
    const rate = e.auditRate;
    const inRange = rate !== undefined && rate > 0 && rate <= 1;
    if ((e.mode === 'auto_with_audit' && !inRange) || (rate !== undefined && !inRange)) {
      ctx.addIssue({ code: 'custom', message: 'auditRateRequired', path: ['auditRate'] });
    }
  });
export type PolicyEntry = z.infer<typeof policyEntrySchema>;

export const approvalPolicySchema = z.strictObject({
  languageCode: languageCodeSchema,
  policyId: z.string().min(1),
  version: z.int().min(1),
  contentTypes: z
    .record(contentTypeSchema, policyEntrySchema)
    .refine((m) => Object.keys(m).length > 0, { message: 'noContentTypes' }),
});
export type ApprovalPolicy = z.infer<typeof approvalPolicySchema>;

/** An agreement report cited as evidence for a move to `auto_with_audit` (from the backend's
 * `content_agreement_report`). `threshold` is the rule the agreement was measured under. */
export const policyEvidenceSchema = z.strictObject({
  reportId: z.string().min(1),
  window: z.strictObject({ from: isoDateTimeSchema, to: isoDateTimeSchema }),
  threshold: share,
  sampleSize: z.int().min(0),
  agreement: share,
  falseApproveRate: share,
  perCheck: z.record(z.string(), z.unknown()),
});
export type PolicyEvidence = z.infer<typeof policyEvidenceSchema>;

export const policyChangeReasonSchema = z.enum(['created', 'manual', 'autoRevert']);

/** One change-log entry. `entry` is the content type's full policy entry after the change, so
 * every past version can be rebuilt from the log alone (decided 2026-11-29). `from` is null when
 * the content type is first declared. */
export const policyChangeSchema = z
  .strictObject({
    changeId: z.string().min(1),
    at: isoDateTimeSchema,
    policyVersion: z.int().min(1),
    contentType: contentTypeSchema,
    from: approvalModeSchema.nullable(),
    to: approvalModeSchema,
    entry: policyEntrySchema,
    reason: policyChangeReasonSchema,
    rationale: z.string().min(1),
    evidence: policyEvidenceSchema.nullable(),
    actor: z.string().min(1),
  })
  .superRefine((c, ctx) => {
    if (c.entry.mode !== c.to) {
      ctx.addIssue({ code: 'custom', message: 'entryModeMismatch', path: ['entry', 'mode'] });
    }
    if (c.to === 'auto_with_audit' && c.evidence === null) {
      ctx.addIssue({ code: 'custom', message: 'evidenceRequired', path: ['evidence'] });
    }
    if (c.reason === 'autoRevert' && c.to !== 'shadow') {
      ctx.addIssue({ code: 'custom', message: 'revertToShadow', path: ['to'] });
    }
    if (c.reason === 'created' && c.from !== null) {
      ctx.addIssue({ code: 'custom', message: 'createdFromNull', path: ['from'] });
    }
  });
export type PolicyChange = z.infer<typeof policyChangeSchema>;

/** Append-only; the first entry records the policy's creation. */
export const policyChangelogSchema = z
  .array(policyChangeSchema)
  .min(1)
  .superRefine((log, ctx) => {
    if (log[0] && log[0].reason !== 'created') {
      ctx.addIssue({ code: 'custom', message: 'firstEntryCreated', path: [0, 'reason'] });
    }
    const seen = new Set<string>();
    log.forEach((c, i) => {
      if (seen.has(c.changeId)) {
        ctx.addIssue({ code: 'custom', message: 'duplicateChangeId', path: [i, 'changeId'] });
      }
      seen.add(c.changeId);
    });
  });

export const validatorConfigSchema = z
  .strictObject({
    id: idSchema,
    /** A name in the validator registry, never a language name. */
    adapter: z.string().min(1),
    /** Matched by prefix: a validator for `text` also runs on `text.word`. */
    contentTypes: z.array(contentTypeSchema).min(1),
    weight: z.number().min(0),
    options: z.record(z.string(), z.unknown()).default({}),
    informational: z.boolean().default(false),
    resources: z.array(z.string().min(1)).default([]),
  })
  .refine((v) => !v.informational || v.weight === 0, {
    message: 'informationalWeight',
    path: ['weight'],
  });
export type ValidatorConfig = z.infer<typeof validatorConfigSchema>;

const uniqueBy =
  <T>(key: (t: T) => string, message: string) =>
  (list: T[], ctx: z.RefinementCtx) => {
    const seen = new Set<string>();
    list.forEach((t, i) => {
      if (seen.has(key(t))) ctx.addIssue({ code: 'custom', message, path: [i] });
      seen.add(key(t));
    });
  };

export const validatorsFileSchema = z.strictObject({
  validators: z
    .array(validatorConfigSchema)
    .superRefine(uniqueBy((v) => v.id, 'duplicateValidator')),
});
export type ValidatorsFile = z.infer<typeof validatorsFileSchema>;

const term = z.enum(['yes', 'no', 'unknown']);
export const resourceUseSchema = z.enum([
  'validation',
  'draftingContext',
  'lexiconEvidence',
  'lookup',
]);
export type ResourceUse = z.infer<typeof resourceUseSchema>;

/** An external resource and its licence audit (R-19). The FR-068 rules are enforced here. */
export const resourceSchema = z
  .strictObject({
    id: z.string().min(1),
    /** `reference`: a source consulted for facts only, such as a locale standard or an orthography
     * description (T159, 2026-12-04). */
    kind: z.enum(['corpus', 'dictionary', 'model', 'tool', 'reference']),
    name: z.string().min(1),
    source: z.string().min(1),
    licence: z.strictObject({
      id: z.string().min(1),
      commercialUse: term,
      shareAlike: term,
      attribution: term,
    }),
    audit: z.strictObject({
      status: z.enum(['pending', 'cleared', 'excluded']),
      auditedAt: isoDateTimeSchema.nullable(),
      auditor: z.string().min(1).nullable(),
      notes: z.string(),
    }),
    allowedUses: z.array(resourceUseSchema),
  })
  .superRefine((r, ctx) => {
    const { commercialUse, shareAlike, attribution } = r.licence;
    if (r.audit.status !== 'cleared' && r.allowedUses.length > 0) {
      ctx.addIssue({ code: 'custom', message: 'usesNeedClearance', path: ['allowedUses'] });
    }
    if (
      r.audit.status === 'cleared' &&
      [commercialUse, shareAlike, attribution].includes('unknown')
    ) {
      ctx.addIssue({ code: 'custom', message: 'unknownTermsBlockClearance', path: ['audit'] });
    }
    if (
      (commercialUse === 'no' || shareAlike === 'yes') &&
      r.allowedUses.includes('draftingContext')
    ) {
      ctx.addIssue({ code: 'custom', message: 'noDraftingContext', path: ['allowedUses'] });
    }
  });
export type Resource = z.infer<typeof resourceSchema>;

export const resourcesFileSchema = z.strictObject({
  resources: z.array(resourceSchema).superRefine(uniqueBy((r) => r.id, 'duplicateResource')),
});
export type ResourcesFile = z.infer<typeof resourcesFileSchema>;

/** `speech.json`: the speech source (research A11). Thresholds stay in the profile. */
export const speechConfigSchema = z.strictObject({
  languageCode: languageCodeSchema,
  source: speechSourceSchema,
  locale: z.string().min(1).nullable().optional(),
  onDeviceOnly: z.boolean().optional(),
});
export type SpeechConfig = z.infer<typeof speechConfigSchema>;

/** `ai-routing.json`: per-task overrides merged over `ai/config/routing.json`. */
export const aiRoutingSchema = z.strictObject({
  languageCode: languageCodeSchema,
  tasks: z.record(
    z.string().min(1),
    z.strictObject({ provider: z.string().min(1), model: z.string().min(1) }),
  ),
});
export type AiRouting = z.infer<typeof aiRoutingSchema>;

/** `tts.json`'s placeholder voice name until the maintainer supplies one. The schema accepts it;
 * synthesis refuses it (`VOICE_NOT_CONFIRMED`) before any provider call (T244). */
export const TTS_VOICE_TO_CONFIRM = 'TO_CONFIRM';
/** `tts.json`'s provider for a language with no text-to-speech (no audio; T234). */
export const TTS_NO_PROVIDER = 'none';

/** A grapheme-to-phoneme adapter for phoneme input (FR-084, T243). */
export const g2pConfigSchema = z.strictObject({
  adapter: z.string().min(1),
  format: z.string().min(1),
});

/** `tts.json` with a provider: every field is part of each clip's fingerprint (T247). */
export const ttsVoiceConfigSchema = z
  .strictObject({
    languageCode: languageCodeSchema,
    /** A text-to-speech adapter registered in `ai/` (checked by the loader). */
    provider: z
      .string()
      .min(1)
      .refine((p) => p !== TTS_NO_PROVIDER, { message: 'providerNone' }),
    model: z.string().min(1),
    voiceName: z.string().min(1),
    /** The voice's own locale, which may differ from the language (R-13). */
    voiceLocale: z.string().min(1),
    /** A natural-language style prompt, for providers that take one; else null. */
    styleInstruction: z.string().min(1).nullable(),
    speakingRate: z.number().positive(),
    pitch: z.number(),
    sampleRateHz: z.int().positive(),
    phoneticInput: z.strictObject({
      supported: z.boolean(),
      formats: z.array(z.string().min(1)),
    }),
    g2p: g2pConfigSchema.nullable().optional(),
    /** Settings with no field here, validated by the adapter's own schema. */
    providerSettings: z.record(z.string(), z.unknown()).optional(),
  })
  .refine((t) => t.phoneticInput.supported === t.phoneticInput.formats.length > 0, {
    message: 'phoneticFormats',
    path: ['phoneticInput'],
  });
export type TtsVoiceSettings = z.infer<typeof ttsVoiceConfigSchema>;

export const ttsNoneConfigSchema = z.strictObject({
  languageCode: languageCodeSchema,
  provider: z.literal(TTS_NO_PROVIDER),
});

/** `tts.json` (contracts/language-bundle.md; T244). Absent, it is `{ provider: "none" }`. */
export const ttsConfigSchema = z.union([ttsNoneConfigSchema, ttsVoiceConfigSchema]);
export type TtsConfig = z.infer<typeof ttsConfigSchema>;

/** The voice settings a provider is given (the `TextToSpeech` `voice`): `tts.json` minus
 * `languageCode` and `g2p`. Null when the language has no provider. */
export function ttsVoiceOf(tts: TtsConfig): Omit<TtsVoiceSettings, 'languageCode' | 'g2p'> | null {
  if (tts.provider === TTS_NO_PROVIDER) return null;
  const { languageCode: _l, g2p: _g, ...voice } = tts as TtsVoiceSettings;
  return voice;
}

/** A whole bundle, after defaults for absent optional parts (FR-066). */
export const languageBundleSchema = z
  .strictObject({
    languageCode: languageCodeSchema,
    profile: languageProfileSchema.optional(),
    approvalPolicy: approvalPolicySchema,
    policyChangelog: policyChangelogSchema,
    validators: validatorsFileSchema,
    resources: resourcesFileSchema,
    speech: speechConfigSchema,
    aiRouting: aiRoutingSchema.optional(),
    tts: ttsConfigSchema,
  })
  .superRefine((b, ctx) => {
    const parts: [string, string | undefined][] = [
      ['profile', b.profile?.languageCode],
      ['approvalPolicy', b.approvalPolicy.languageCode],
      ['speech', b.speech.languageCode],
      ['aiRouting', b.aiRouting?.languageCode],
      ['tts', b.tts.languageCode],
    ];
    for (const [part, code] of parts) {
      if (code !== undefined && code !== b.languageCode) {
        ctx.addIssue({ code: 'custom', message: 'languageCodeMismatch', path: [part] });
      }
    }
    const ids = new Set(b.resources.resources.map((r) => r.id));
    b.validators.validators.forEach((v, i) => {
      for (const id of v.resources) {
        if (!ids.has(id)) {
          ctx.addIssue({ code: 'custom', message: 'unknownResource', path: ['validators', i] });
        }
      }
    });
  });
export type LanguageBundle = z.infer<typeof languageBundleSchema>;

/** An item's content type: its declared `contentType`, or else its `kind`. */
export const contentTypeOf = (item: { kind: string; contentType?: string | undefined }): string =>
  item.contentType ?? item.kind;

/** Items whose exact content type has no entry in the policy (`UNDECLARED_CONTENT_TYPE`). There
 * is no inheritance: `text.word` never falls back to `text`. */
export function undeclaredContentTypes(
  policy: Pick<ApprovalPolicy, 'contentTypes'>,
  items: readonly { itemId: string; kind: string; contentType?: string | undefined }[],
): { itemId: string; contentType: string }[] {
  return items
    .map((i) => ({ itemId: i.itemId, contentType: contentTypeOf(i) }))
    .filter((i) => !Object.hasOwn(policy.contentTypes, i.contentType));
}

/** One declared policy version, rebuilt from the change log. It is in force from `from` until
 * the next version's `from`. */
export type PolicyVersion = {
  version: number;
  from: string;
  contentTypes: Readonly<Record<string, PolicyEntry>>;
};

/** Every declared version of one language's policy, oldest first, plus the log it came from. */
export type PolicyHistory = {
  languageCode: string;
  policyId: string;
  versions: readonly PolicyVersion[];
  changes: readonly PolicyChange[];
};

/**
 * Rebuilds every policy version from the change log. The log must start at version 1, step up
 * by one at a time, keep `at` in order, and state each change's previous mode correctly (`from`
 * is null when a content type is first declared). Returns the first problem found otherwise.
 */
export function policyHistoryFrom(
  policy: Pick<ApprovalPolicy, 'languageCode' | 'policyId'>,
  log: readonly PolicyChange[],
): { ok: true; value: PolicyHistory } | { ok: false; error: string } {
  const versions: PolicyVersion[] = [];
  let current: Record<string, PolicyEntry> = {};
  let previous: PolicyChange | undefined;
  for (const [i, c] of log.entries()) {
    const last = versions.at(-1);
    if (
      !last
        ? c.policyVersion !== 1
        : c.policyVersion !== last.version && c.policyVersion !== last.version + 1
    ) {
      return { ok: false, error: `entry ${i}: version ${c.policyVersion} out of sequence` };
    }
    if (previous && Date.parse(c.at) < Date.parse(previous.at)) {
      return { ok: false, error: `entry ${i}: earlier than the entry before it` };
    }
    const before = current[c.contentType]?.mode ?? null;
    if (c.from !== before) {
      return {
        ok: false,
        error: `entry ${i}: from ${String(c.from)}, but ${c.contentType} was ${String(before)}`,
      };
    }
    current = { ...current, [c.contentType]: c.entry };
    if (!last || c.policyVersion !== last.version) {
      versions.push({ version: c.policyVersion, from: c.at, contentTypes: current });
    } else {
      versions[versions.length - 1] = { ...last, contentTypes: current };
    }
    previous = c;
  }
  return {
    ok: true,
    value: { languageCode: policy.languageCode, policyId: policy.policyId, versions, changes: log },
  };
}

/** Whether a validator configured for `validatorType` runs on items of `contentType`. Prefix
 * matching only ever adds checks: `text` covers `text.word`, never the reverse. */
export const validatorApplies = (validatorType: string, contentType: string): boolean =>
  contentType === validatorType || contentType.startsWith(`${validatorType}.`);
