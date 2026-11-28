<!--
Sync Impact Report
==================
Version change: 1.1.0 → 2.0.0
Bump rationale: MAJOR. Principle IV is redefined. Approval no longer always means a
native-speaker reviewer; it means approval under a versioned, configurable approval policy.
Rules that depended on "reviewed" now read "approved under the policy in force".

Modified principles:
  IV. AI Safety Gate (title unchanged)
    - Replaced "approved once, before release, by a native-speaker reviewer" with approval
      under the policy in force for the item's language and content type.
    - Added: each approval records who or what approved it (human reviewer ID, or automated
      policy ID and version) and the evidence (validation scores).
    - Added: three approval policies as versioned configuration data: human, shadow,
      auto_with_audit. No fully automatic policy is allowed: automated approval always
      comes with ongoing sampled human audit, so automatic reversion can always fire.
    - Added: shadow is the default and launch policy for every language and content type.
    - Added: moving to auto_with_audit needs recorded Shadow Mode evidence that meets
      the bar in the policy file, logged with date and rationale in the policy change log.
      Policy reverts to shadow automatically if audited agreement falls below the bar.
    - Redefined: "unreviewed" means unapproved under the policy in force.
    - Added: items already approved stay approved when a policy changes.
    - Unchanged: dynamic composition from approved components, provenance, the
      standard-variety baseline, withdrawal and correction.
    - Rationale rewritten.
  VII. Test-First Core Engine: the TDD scope "the AI safety and review gate" now reads
    "the AI safety gate, including approval-policy evaluation and automatic reversion".

Modified sections:
  Product & Platform Constraints: release tooling blocks any item not approved under the
    approval policy in force (was: "whose review status is not approved").
  Development Workflow & Quality Gates: checklist item 3 now reads "No target-language
    content unapproved under the approval policy in force can reach learners".

Added sections: none
Removed sections: none

Templates reviewed (not modified; they read the constitution at runtime):
  ✅ .specify/templates/plan-template.md: the Constitution Check picks up the new
     Principle IV as written
  ✅ .specify/templates/spec-template.md: no conflict
  ✅ .specify/templates/tasks-template.md: no conflict
  ✅ .specify/templates/checklist-template.md: no conflict

Downstream artifacts affected (not modified by this command):
  ⚠ specs/001-core-learning-loop/spec.md: FR-010 and FR-012 say "review status".
    Nothing is defined for approval policies, the policy file, the policy change log,
    Shadow Mode agreement recording or automatic reversion.
  ⚠ specs/001-core-learning-loop/data-model.md, plan.md, research.md, contracts/
    (lesson-pack.md, backend-api.md, tools-cli.md), tasks.md: these model approval as a
    human-reviewer step only.
  ⚠ content-schema/src/item.ts: the review schema says only a reviewer moves an item to
    `approved` and requires `reviewerId` for approval. That is still compliant under the
    launch policy (shadow). It does not yet record the approver kind, the policy
    ID/version or the validation scores that Principle IV now requires for every approval,
    including shadow approvals.

Resolved during drafting:
  AUTO_POLICY_MONITORING: An `auto` policy (automated approval only) was drafted but has
    been removed. With no human audit there would be no audited agreement figure, so
    automatic reversion could never fire for it. Fully automatic approval would need a
    future amendment that defines how it is monitored.

Deferred TODOs:
  TODO(POLICY_FILE_LOCATION): Where the policy file and change log live, and their format.
    To be resolved in the next amendment: policies live in each language's bundle under
    content/languages/<code>/.
-->

# Soro Constitution

## Core Principles

### I. Language-Agnostic Core

- The engine MUST NOT contain logic specific to any language.
- Adding a language MUST require only data (a language profile), content and review.
  It MUST NOT require an engine redesign.
- All lessons, assets and validation rules MUST be keyed by `language_code`.
- A course MUST be defined as a target language taught from a base language.

**Rationale**: Soro's value grows with every language it supports. Per-language
engine code would make each new language more expensive and riskier than the
last.

### II. Data-Driven Language Profiles

- Each language profile MUST declare its script, writing direction, word
  segmentation, orthographic marks, accepted input equivalences (for example,
  unmarked characters typed on standard keyboards) and linguistic feature dimensions
  (for example, tone, vowel length, gender).
- Each language profile MUST declare the standard variety used as its review baseline
  (see Principle IV).
- The engine MUST classify learner errors by the dimensions a profile declares and MUST
  report each dimension separately. A profile that omits a dimension skips it with no
  code changes.
- All text MUST be Unicode-normalised to NFC before comparison.
- The engine MUST NOT assume Latin script, left-to-right text or space-delimited words.
- If a language needs a capability the engine lacks, that capability MUST be added as a
  generic, profile-configurable capability, never as a language-specific special case.
- A synthetic, non-production test language MUST exist in the test suite to prove the
  engine is language-agnostic.

**Rationale**: Profiles keep linguistic knowledge in reviewable data rather than
code. The synthetic language catches hidden assumptions that real languages miss.

### III. Teach Strictly, Accept Leniently

- Content shown or played to learners MUST be correct in every feature dimension.
- Answer strictness MUST be configurable per exercise and per dimension, so that
  accent, keyboard and learner-level variation can be tolerated.
- When an accepted answer contains an error in a declared dimension, the learner MUST
  still be shown the correct form.

**Rationale**: Learners should not be penalised for keyboard limits or early-stage
mistakes, but they must never learn a wrong form.

### IV. AI Safety Gate

- Every content item (text and audio) reaching learners, whether AI-drafted or
  human-authored, MUST be approved under the approval policy in force for its language and
  content type.
- Each approval MUST record who or what approved it (a human reviewer ID, or an automated
  policy ID and version) and the evidence (validation scores).
- Approval policies MUST be versioned configuration data. The allowed policies are:
  - `human`: a native-speaker reviewer approves every item;
  - `shadow`: a native-speaker reviewer approves every item, and the automated
    validation scores and the agreement between human and automation are recorded;
  - `auto_with_audit`: items scoring above a threshold are approved automatically, and a
    human audits a random sample of auto-approved items on an ongoing basis.
- Automated approval MUST always be subject to ongoing sampled human audit. A policy of
  automated approval alone is not permitted.
- The default and launch policy for every language and content type MUST be `shadow`.
- Moving a language or content type to `auto_with_audit` MUST be justified by
  recorded Shadow Mode evidence that meets the bar defined in the policy file (for
  example, agreement rate and minimum sample size per content type). Each move MUST be
  logged in the policy change log with its date and rationale.
- If audited agreement later falls below the bar, the policy MUST automatically revert
  to `shadow`.
- Items already approved MUST stay approved when a policy changes.
- Dynamic content MAY be served without fresh approval only if it is composed entirely of
  previously approved components (templates, lexicon, audio).
- Free-form AI-generated text or audio in the target language MUST NOT reach a learner
  without passing the approval policy in force. "Unreviewed" content means content not
  approved under that policy.
- Every content item MUST record its provenance and approval status.
- Human review and automated validation MUST be performed against the standard variety
  the language profile declares.
- Approved content found to be wrong MUST be withdrawable or correctable after release,
  including in lessons already downloaded.

**Rationale**: AI drafting makes content cheap to produce. Requiring a human to approve
every item stops scaling as languages and content grow. Shadow Mode measures, against
native-speaker judgement, how far automated validation can be trusted before any human
step is removed. Automation is earned per language and content type on recorded evidence,
and it is withdrawn automatically when that evidence weakens. Ongoing human audit is what
makes that withdrawal possible, so automation never runs unaudited. Recording the approver and
evidence keeps the gate auditable. Withdrawal and correction mean a mistake that gets past
approval can still be fixed for every learner.

### V. Structural Internationalisation

- User-facing strings MUST NOT be hardcoded.
- Interface language, course base language and target language MUST be modelled as
  distinct concepts.
- All copy MUST live in locale files that support plurals, interpolation and
  right-to-left layout.

**Rationale**: Learners come from many base languages. Retrofitting i18n is far
costlier than building it in from the start.

### VI. Offline-First

- Lessons MUST be completable offline.
- Progress made offline MUST never be lost.
- Offline progress MUST sync using a defined, deterministic conflict-resolution rule.
  The rule MUST be documented and covered by tests.

**Rationale**: Many learners have intermittent or expensive connectivity. Lost
progress destroys trust and motivation.

### VII. Test-First Core Engine (NON-NEGOTIABLE)

- Strict TDD (tests written first, seen to fail, then red-green-refactor) is MANDATORY
  for the core engine:
  - language profile loading;
  - answer validation and error classification;
  - Unicode normalisation;
  - the AI safety gate, including approval-policy evaluation and automatic reversion;
  - offline sync and conflict resolution.
- Core-engine tests MUST include cases run against the synthetic test language
  (Principle II).
- All other production code MUST ship with tests. The order of writing tests and code
  is flexible.
- Throwaway UI prototypes and design spikes are exempt, but MUST NOT be merged to
  production without tests.

**Rationale**: The core engine encodes Soro's correctness and safety guarantees.
Regressions there silently teach learners wrong forms or lose their progress.

### VIII. Simplicity (YAGNI)

- Build the simplest design that meets current, specified requirements.
- Speculative features, abstractions and configuration MUST NOT be added.
- Any added complexity MUST be justified in the feature plan's Complexity Tracking.
- **Exception**: Principles I, II and V are deliberate up-front investments. Generality
  they require is not a YAGNI violation.

**Rationale**: A solo-maintained product has to stay small enough to understand.
The listed exceptions are the few places where generality pays for itself.

### IX. Security & Privacy

- Secrets (API keys, credentials, signing keys) MUST NOT be committed to the repository
  or embedded in the shipped app binary.
- Calls to AI providers and other privileged services MUST go through a backend the
  project controls, never directly from the client using a privileged key.
- Learner data MUST be limited to what a specified feature needs. Data stored on the
  device and in transit MUST be protected (platform secure storage; TLS for all network
  traffic).
- Any learner audio or voice data, if collected, MUST require explicit opt-in consent
  and MUST state its retention period.
- All input from the network and from content files MUST be validated before use.
- Permissions requested from the device MUST be the minimum each feature needs.

**Rationale**: A mobile app ships its binary to every user, so anything embedded in
it is public. Learners trust Soro with personal progress and possibly their voice.

### X. Accessibility & UX Consistency

- UI MUST meet WCAG 2.2 AA where applicable to mobile, including screen-reader labels,
  sufficient contrast, dynamic text sizing and touch targets of at least 44×44 pt.
- Exercises MUST NOT rely on a single sense alone. Audio-dependent items MUST offer a
  text or visual alternative, or a skip that is not penalised.
- UI MUST be built from a shared set of design tokens and components. One-off styling
  MUST be justified in the feature plan.
- Layouts MUST render correctly in right-to-left and in non-Latin scripts (aligned with
  Principles II and V).

**Rationale**: Language learning should be open to everyone. A consistent UI lowers
cognitive load while the learner is concentrating on a new language.

## Product & Platform Constraints

- Soro is a mobile application. Specific frameworks, languages and services are chosen
  per feature in `/speckit-plan` and MUST satisfy every principle above.
- Lesson content, audio and language profiles MUST be packaged so that they can be
  downloaded and used offline (Principle VI).
- Language profiles and content MUST be versioned data artifacts, separate from engine
  code (Principles I and II).
- Content release tooling MUST block release of any item not approved under the
  approval policy in force (Principle IV).

## Development Workflow & Quality Gates

- Every feature follows the Spec Kit flow: specify → (clarify) → plan → tasks →
  implement.
- The plan's **Constitution Check** MUST pass before design begins and MUST be
  re-checked after design. Any violation MUST be recorded in Complexity Tracking with a
  justification, or the design changed.
- Every change merges via a pull request that MUST pass automated CI checks (tests, lint,
  type checks, accessibility checks).
- Before merging to the main branch, the maintainer MUST self-review against this
  checklist:
  1. All tests pass, including synthetic-language tests for core-engine changes.
  2. No hardcoded user-facing strings and no language-specific engine logic.
  3. No target-language content unapproved under the approval policy in force can
     reach learners.
  4. Offline behaviour and sync are unaffected, or covered by new tests.
  5. No secrets in code or in the app binary. Permissions are the minimum needed.
  6. Accessibility checks completed for any changed UI.
- Prototypes and spikes live on separate branches and MUST meet Principle VII before
  they are merged to production.

## Governance

- This constitution supersedes all other development practices for Soro. Where any
  guidance conflicts with it, the constitution wins.
- **Amendments**: The project is maintained by a solo developer, who approves
  amendments. Each amendment MUST be made through `/speckit-constitution`, MUST update
  the Sync Impact Report, and MUST state how affected code or content will be brought
  into compliance.
- **Versioning**: Semantic versioning.
  - MAJOR: a principle or governance rule is removed or redefined incompatibly.
  - MINOR: a principle or section is added, or guidance is materially expanded.
  - PATCH: clarifications and wording changes with no semantic effect.
- **Compliance review**: Every plan's Constitution Check and every pre-merge
  self-review MUST verify compliance. The full constitution SHOULD be reviewed for
  relevance whenever a new language is onboarded, or at least once per quarter.

**Version**: 2.0.0 | **Ratified**: 2026-11-28 | **Last Amended**: 2026-11-28
