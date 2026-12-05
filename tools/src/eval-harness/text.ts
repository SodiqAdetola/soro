// The text eval harness (R-12, T134; research A14, A16). It runs an eval set through one or more
// candidate provider/model pairs and scores each on:
//   - mark accuracy per profile dimension (for example tone and underdot), from items whose
//     reference is the fully marked text: the candidate's corrected text is compared with the
//     reference by the engine's own grader, word by word, with every dimension strict;
//   - structured-output validity (the share of calls whose output matched the schema, first try
//     or after the client's retries);
//   - cost (total, and per 100 items) and latency;
//   - grammaticality, from native-speaker ratings of the drafted output (`ratings`), when given.
// Everything language-specific comes from the profile and the eval set (Principle I).
import {
  AI_OUTPUT_SCHEMAS,
  type AiOutputSchemaName,
  type LanguageProfile,
} from '@soro/content-schema';
import { initEngine, joinWords, tokenize, validateAnswer } from '@soro/engine';
import type { TextGenerator } from '@soro/ai';

export type TextEvalItem = {
  evalId: string;
  task: string;
  /** Prompt input. The runner adds `languageName`, `baseLanguageName` and `profileRules`. */
  input: Record<string, unknown>;
  /** For `check.toneDiacritics`: the fully marked reference text (verified by a reviewer). */
  reference?: string;
};

export type TextEvalSet = {
  languageCode: string;
  /** Who verified the set (pseudonymous reviewer IDs) and when. */
  verifiedBy: string[];
  items: TextEvalItem[];
};

export type Candidate = { id: string; provider: string; model: string };

export type ItemResult = {
  evalId: string;
  task: string;
  ok: boolean;
  error?: string;
  costUsd: number;
  latencyMs: number;
  output?: unknown;
  /** Mark items only: the candidate's corrected text and per-dimension word errors. */
  corrected?: string;
  words?: number;
  wrongWordsByDimension?: Record<string, number>;
};

export type TaskSummary = {
  items: number;
  validOutputRate: number;
  costUsd: number;
  costPer100Usd: number;
  meanLatencyMs: number;
  /** Mark items only: 1 − (words wrong in the dimension ÷ words), per dimension. */
  markAccuracy?: Record<string, number>;
  exactMatchRate?: number;
  /** Mean native-speaker rating (1–5) of drafted output, when ratings are given. */
  grammaticality?: { meanRating: number; rated: number };
};

export type CandidateReport = {
  candidate: Candidate;
  tasks: Record<string, TaskSummary>;
  results: ItemResult[];
};

/** A prompt version's output schema, read from its frontmatter (`outputSchema`), since a task's
 * schema can change between versions (T259: `draft.sentence` 2). */
export type OutputSchemaOf = (task: string, version: string) => AiOutputSchemaName | undefined;

type CheckOutput = { words: { index: number; ok: boolean; suggestion?: string }[] };

/** Applies a mark check's suggestions to the text it checked. */
export function applySuggestions(
  text: string,
  output: CheckOutput,
  profile: LanguageProfile,
): string {
  const words = tokenize(text, profile).map((t) => t.text);
  for (const w of output.words) {
    if (!w.ok && w.suggestion && w.index >= 0 && w.index < words.length) {
      words[w.index] = w.suggestion;
    }
  }
  return joinWords(words, profile);
}

/** Per-dimension word errors of `actual` against the reference, by the engine's grader. */
export function markErrors(
  actual: string,
  reference: string,
  profile: LanguageProfile,
): { words: number; wrongWordsByDimension: Record<string, number>; exact: boolean } {
  initEngine();
  const strict = Object.fromEntries(profile.dimensions.map((d) => [d.id, 'strict' as const]));
  const words = tokenize(reference, profile).length;
  const r = validateAnswer({
    input: actual,
    accepted: [reference],
    profile,
    strictness: strict,
    ignoreCaseAndPunctuation: true,
  });
  const byDim: Record<string, number> = Object.fromEntries(
    profile.dimensions.map((d) => [d.id, 0]),
  );
  if (!('outcome' in r)) {
    // The engine is unavailable (its start-up self-check failed): nothing can be scored.
    for (const d of profile.dimensions) byDim[d.id] = words;
    return { words, wrongWordsByDimension: byDim, exact: false };
  }
  const v = r;
  const letterWrong = new Set(
    v.differences.filter((d) => d.kind === 'letter').map((d) => d.position.token),
  );
  // A different number of words, or any letter difference, makes those words wrong in every
  // dimension: their marks cannot be compared.
  const sameLength = tokenize(actual, profile).length === words;
  for (const dim of profile.dimensions) {
    const wrong = new Set(letterWrong);
    for (const d of v.differences) {
      if (d.dimensionId === dim.id && d.kind !== 'letter') wrong.add(d.position.token);
    }
    byDim[dim.id] = sameLength ? wrong.size : words;
  }
  return {
    words,
    wrongWordsByDimension: byDim,
    exact: sameLength && v.outcome === 'correct' && v.differences.length === 0,
  };
}

const round = (n: number, places = 4) => Math.round(n * 10 ** places) / 10 ** places;

export async function runTextEval(opts: {
  set: TextEvalSet;
  profile: LanguageProfile;
  candidate: Candidate;
  generator: TextGenerator;
  promptVersion: (task: string) => string;
  outputSchema: OutputSchemaOf;
  /** Added to every item's input (language names, profile rules). */
  commonInput: Record<string, unknown>;
  /** Native-speaker ratings (1–5) by eval ID, for drafted output. */
  ratings?: Readonly<Record<string, number>>;
}): Promise<CandidateReport> {
  const results: ItemResult[] = [];
  for (const item of opts.set.items) {
    const version = opts.promptVersion(item.task);
    const schemaName = opts.outputSchema(item.task, version);
    if (!schemaName || !Object.hasOwn(AI_OUTPUT_SCHEMAS, schemaName)) {
      throw new Error(`${item.evalId}: no output schema for ${item.task}/${version}`);
    }
    const t0 = Date.now();
    const r = await opts.generator.generate({
      task: item.task,
      promptRef: { id: item.task, version },
      input: { ...opts.commonInput, ...item.input },
      schema: AI_OUTPUT_SCHEMAS[schemaName] as never,
      languageCode: opts.set.languageCode,
    });
    const base: ItemResult = {
      evalId: item.evalId,
      task: item.task,
      ok: r.ok,
      costUsd: r.provenance?.costUsd ?? 0,
      latencyMs: r.provenance?.latencyMs ?? Date.now() - t0,
    };
    if (!r.ok) {
      results.push({ ...base, error: r.error });
      continue;
    }
    if (item.task === 'check.toneDiacritics' && item.reference !== undefined) {
      const corrected = applySuggestions(
        String(item.input.text ?? ''),
        r.value as CheckOutput,
        opts.profile,
      );
      const m = markErrors(corrected, item.reference, opts.profile);
      results.push({
        ...base,
        output: r.value,
        corrected,
        words: m.words,
        wrongWordsByDimension: m.wrongWordsByDimension,
      });
    } else {
      results.push({ ...base, output: r.value });
    }
  }

  const tasks: Record<string, TaskSummary> = {};
  for (const task of [...new Set(results.map((r) => r.task))]) {
    const rs = results.filter((r) => r.task === task);
    const cost = rs.reduce((s, r) => s + r.costUsd, 0);
    const summary: TaskSummary = {
      items: rs.length,
      validOutputRate: round(rs.filter((r) => r.ok).length / rs.length),
      costUsd: round(cost, 6),
      costPer100Usd: round((cost / rs.length) * 100, 6),
      meanLatencyMs: Math.round(rs.reduce((s, r) => s + r.latencyMs, 0) / rs.length),
    };
    const marked = opts.set.items.filter((i) => i.task === task && i.reference !== undefined);
    if (marked.length) {
      // A failed call counts as every word wrong.
      const words = (r: ItemResult) =>
        r.words ??
        tokenize(marked.find((i) => i.evalId === r.evalId)?.reference ?? '', opts.profile).length;
      const total = rs.reduce((s, r) => s + words(r), 0);
      summary.markAccuracy = Object.fromEntries(
        opts.profile.dimensions.map((d) => [
          d.id,
          round(
            total
              ? 1 -
                  rs.reduce((s, r) => s + (r.wrongWordsByDimension?.[d.id] ?? words(r)), 0) / total
              : 0,
          ),
        ]),
      );
      summary.exactMatchRate = round(
        rs.filter(
          (r) =>
            r.wrongWordsByDimension && Object.values(r.wrongWordsByDimension).every((n) => n === 0),
        ).length / rs.length,
      );
    }
    const rated = rs.filter((r) => opts.ratings?.[r.evalId] !== undefined);
    if (rated.length) {
      summary.grammaticality = {
        meanRating: round(
          rated.reduce((s, r) => s + opts.ratings![r.evalId]!, 0) / rated.length,
          2,
        ),
        rated: rated.length,
      };
    }
    tasks[task] = summary;
  }
  return { candidate: opts.candidate, tasks, results };
}

/** A CSV sheet for native-speaker grammaticality ratings of drafted output (1–5). */
export function ratingSheet(reports: CandidateReport[]): string {
  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const rows = ['evalId,candidate,task,output,rating'];
  for (const rep of reports) {
    for (const r of rep.results) {
      if (!r.ok || r.task === 'check.toneDiacritics') continue;
      rows.push([r.evalId, rep.candidate.id, r.task, esc(JSON.stringify(r.output)), ''].join(','));
    }
  }
  return rows.join('\n') + '\n';
}
