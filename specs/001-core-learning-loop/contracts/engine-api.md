# Contract: `engine/` public API

`engine/` is pure TypeScript with no runtime dependencies (research A2). It is consumed by
`frontend/`, `backend/` Edge Functions (Deno) and `tools/`.

**Stability rule**: changing any exported signature requires a changeset entry and updates to
every consumer in the same pull request.

## Profiles

```ts
loadProfile(json: unknown): Result<LanguageProfile, ProfileError[]>   // validates with content-schema
```

## Normalisation

```ts
normalize(text: string): string        // NFC; idempotent
tokenize(text: string, profile: LanguageProfile): Token[]   // uses profile.segmentation, never assumes spaces
```

## Answer validation and classification (FR-014 to FR-021)

```ts
validateAnswer(args: {
  input: string;
  accepted: string[];                       // approved alternatives
  profile: LanguageProfile;
  strictness: Record<DimensionId, 'strict' | 'lenient' | 'ignore'>;
  ignoreCaseAndPunctuation?: boolean;       // default true (FR-020)
}): {
  outcome: 'correct' | 'acceptedWithDifferences' | 'incorrect';
  matched: string;                          // the accepted answer used for feedback (correct form)
  differences: Difference[];                // one entry per dimension per position
}

type Difference = {
  dimensionId: DimensionId;                 // from the profile, e.g. 'tone', 'underdot'
  kind: 'missing' | 'wrong' | 'extra' | 'letter';
  position: { token: number; char: number };
  expected: string;
  actual: string;
};
```

**Guarantees** (each covered by property tests and by tests against the synthetic language):

- The result is identical for NFC and NFD forms of the same input.
- A difference is reported only for a dimension the profile declares.
- `lenient` accepts a `missing` mark and any declared input equivalence, but not a `wrong` mark.
- For a dimension whose `unmarkedValue` is set, an omitted mark counts as `missing`. In lenient
  mode, `missing` is accepted (FR-017 note).
- `acceptedWithDifferences` always comes with a non-empty `differences` list (FR-018).
- The engine contains no literal language code checks.

## Speech matching (FR-022)

```ts
matchSpeech(args: { transcript: string; accepted: string[]; profile: LanguageProfile })
  : { outcome: 'correct' | 'incorrect'; matched?: string; score: number }
```

The transcript and the accepted answers are both normalised. The dimensions listed in
`profile.speech.stripDimensions` are stripped, then tokens are aligned. Tone is never scored.

## Lesson runner (FR-021, FR-027 to FR-029)

```ts
createLessonSession(lesson, exercises, opts: { listeningEnabled, speakingEnabled, withdrawnItemIds }): Session
session.next(): Exercise | null
session.submit(exerciseId, outcome): Session
session.skipModality('listening' | 'speaking'): Session
session.skipExercise(exerciseId, reason: 'mediaFailure' | 'withdrawn'): Session
session.isComplete(): boolean
session.serialize(): AttemptState     // persisted after every answer
```

## Sync merge (FR-037, FR-045, FR-046)

```ts
merge(a: ProgressState, b: ProgressState): ProgressState
applyOps(state: ProgressState, ops: SyncOp[]): ProgressState   // ignores already-applied opIds
hlcNow(prev: Hlc, wallMs: number, deviceId: string): Hlc
```

**Laws** (proved with fast-check property tests):

- The merge is commutative, associative and idempotent.
- Completions and unlocks never decrease.
- Applying the same ops more than once gives the same result as applying them once.
