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
  /** Verified answers, never sent to the model: for `draft.item`, each item's approved form (its
   * drafted form is scored against it, like a mark item); for `draft.alternatives`, answers a
   * fluent speaker accepts (reported as found or missed). */
  expected?: { forms?: Record<string, string>; alternatives?: string[] };
};

/** A drafted form scored against its approved form. */
export type FormScore = {
  learningItemId: string;
  form?: string;
  reference: string;
  words: number;
  wrongWordsByDimension: Record<string, number>;
  exact: boolean;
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
  /** `draft.item` with expected forms: each drafted form against the approved one. */
  forms?: FormScore[];
  /** `draft.alternatives` with expected answers: which the model gave and which it missed. */
  expectedFound?: string[];
  expectedMissed?: string[];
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
  /** `draft.item` with expected forms: per-dimension word accuracy of the drafted forms against
   * the approved ones (a missing form counts as every word wrong), and the share exactly right. */
  formMarkAccuracy?: Record<string, number>;
  formExactRate?: number;
  /** `draft.alternatives` with expected answers: the share of them the model gave. */
  expectedAlternativesRecall?: number;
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
    } else if (item.task === 'draft.item' && item.expected?.forms) {
      const drafted = new Map(
        ((r.value as { items?: { learningItemId: string; form?: string }[] }).items ?? []).map(
          (i) => [i.learningItemId, i.form],
        ),
      );
      const forms = Object.entries(item.expected.forms).map(([learningItemId, reference]) => {
        const form = drafted.get(learningItemId);
        const m = form
          ? markErrors(form, reference, opts.profile)
          : {
              words: tokenize(reference, opts.profile).length,
              wrongWordsByDimension: Object.fromEntries(
                opts.profile.dimensions.map((d) => [
                  d.id,
                  tokenize(reference, opts.profile).length,
                ]),
              ),
              exact: false,
            };
        return { learningItemId, ...(form !== undefined ? { form } : {}), reference, ...m };
      });
      results.push({ ...base, output: r.value, forms });
    } else if (item.task === 'draft.alternatives' && item.expected?.alternatives?.length) {
      const given = (r.value as { alternatives?: string[] }).alternatives ?? [];
      const norm = (x: string) =>
        x
          .normalize('NFC')
          .toLowerCase()
          .replace(/[.,!?;:…]/g, '')
          .replace(/\s+/g, ' ')
          .trim();
      const set = new Set(given.map(norm));
      const exp = item.expected.alternatives;
      results.push({
        ...base,
        output: r.value,
        expectedFound: exp.filter((a) => set.has(norm(a))),
        expectedMissed: exp.filter((a) => !set.has(norm(a))),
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
    const withForms = opts.set.items.filter((i) => i.task === task && i.expected?.forms);
    if (task === 'draft.item' && withForms.length) {
      // A failed call counts as every form missing.
      const scores: FormScore[] = withForms.flatMap((i) => {
        const got = rs.find((r) => r.evalId === i.evalId)?.forms;
        if (got) return got;
        return Object.entries(i.expected!.forms!).map(([learningItemId, reference]) => {
          const n = tokenize(reference, opts.profile).length;
          return {
            learningItemId,
            reference,
            words: n,
            wrongWordsByDimension: Object.fromEntries(
              opts.profile.dimensions.map((d) => [d.id, n]),
            ),
            exact: false,
          };
        });
      });
      const total = scores.reduce((s, f) => s + f.words, 0);
      summary.formMarkAccuracy = Object.fromEntries(
        opts.profile.dimensions.map((d) => [
          d.id,
          round(
            total
              ? 1 -
                  scores.reduce((s, f) => s + (f.wrongWordsByDimension[d.id] ?? f.words), 0) / total
              : 0,
          ),
        ]),
      );
      summary.formExactRate = round(scores.filter((f) => f.exact).length / scores.length);
    }
    const withAlts = opts.set.items.filter(
      (i) => i.task === task && i.expected?.alternatives?.length,
    );
    if (withAlts.length) {
      const total = withAlts.reduce((s, i) => s + i.expected!.alternatives!.length, 0);
      const found = rs.reduce((s, r) => s + (r.expectedFound?.length ?? 0), 0);
      summary.expectedAlternativesRecall = round(found / total);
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

/** A side-by-side Markdown sheet of every candidate's output on each eval item, for the reviewer
 * to judge (tones, naturalness, meaning). Private when the eval set is: it quotes the set. */
export function comparisonSheet(
  set: TextEvalSet,
  reports: CandidateReport[],
  meta: { suiteId: string; at: string; dimensionLabels?: Record<string, string> },
): string {
  const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
  const ids = reports.map((r) => r.candidate.id);
  const result = (rep: CandidateReport, evalId: string) =>
    rep.results.find((r) => r.evalId === evalId);
  const failed = (r: ItemResult | undefined) => (!r ? '(not run)' : `(failed: ${r.error ?? '?'})`);
  const dimLabel = (d: string) => meta.dimensionLabels?.[d] ?? d;
  const pct = (n: number | undefined) => (n === undefined ? '' : `${Math.round(n * 100)}%`);
  const usd = (n: number) => `$${n.toFixed(4)}`;
  const L: string[] = [];
  L.push(
    `# ${meta.suiteId}: side-by-side`,
    '',
    `Run ${meta.at}. Candidates: ${ids.join(', ')}.`,
    '',
  );

  // Summary.
  const dims = [
    ...new Set(reports.flatMap((r) => Object.keys(r.tasks['draft.item']?.formMarkAccuracy ?? {}))),
  ];
  L.push('## Scores', '');
  L.push(`| | ${ids.join(' | ')} |`, `|---|${ids.map(() => '---').join('|')}|`);
  const row = (label: string, f: (r: CandidateReport) => string) =>
    L.push(`| ${label} | ${reports.map(f).join(' | ')} |`);
  for (const d of dims) {
    row(`Words and phrases: ${dimLabel(d)} accuracy (by word)`, (r) =>
      pct(r.tasks['draft.item']?.formMarkAccuracy?.[d]),
    );
  }
  row('Words and phrases: exactly the approved form', (r) =>
    pct(r.tasks['draft.item']?.formExactRate),
  );
  row('Alternatives: plan’s “also accept” forms found', (r) =>
    pct(r.tasks['draft.alternatives']?.expectedAlternativesRecall),
  );
  for (const t of ['draft.item', 'draft.sentence', 'draft.alternatives']) {
    row(`${t}: valid output`, (r) => pct(r.tasks[t]?.validOutputRate));
  }
  row('Cost', (r) => usd(Object.values(r.tasks).reduce((s, t) => s + t.costUsd, 0)));
  row('Mean latency', (r) => {
    const ts = Object.values(r.tasks);
    const n = ts.reduce((s, t) => s + t.items, 0);
    return n
      ? `${(ts.reduce((s, t) => s + t.meanLatencyMs * t.items, 0) / n / 1000).toFixed(1)} s`
      : '';
  });
  const total = reports.reduce(
    (s, r) => s + Object.values(r.tasks).reduce((x, t) => x + t.costUsd, 0),
    0,
  );
  L.push('', `**Total cost: ${usd(total)}** (from each response's reported token use).`, '');

  // A. Drafted forms.
  const itemEvals = set.items.filter((i) => i.task === 'draft.item' && i.expected?.forms);
  if (itemEvals.length) {
    L.push(
      '## A. Words and phrases: the model writes the Yoruba from the English',
      '',
      '✓ = exactly the approved form; otherwise the dimensions that differ.',
      '',
    );
    for (const i of itemEvals) {
      const glosses = new Map(
        ((i.input.targetItems as { learningItemId: string; gloss: string }[]) ?? []).map((t) => [
          t.learningItemId,
          t.gloss,
        ]),
      );
      L.push(
        `### ${i.evalId}`,
        '',
        `| English | Approved | ${ids.join(' | ')} | Your judgement |`,
        `|---|---|${ids.map(() => '---').join('|')}|---|`,
      );
      for (const [id, ref] of Object.entries(i.expected!.forms!)) {
        const cells = reports.map((rep) => {
          const r = result(rep, i.evalId);
          if (!r?.ok) return failed(r);
          const f = r.forms?.find((x) => x.learningItemId === id);
          if (!f?.form) return '(no form)';
          const wrong = Object.entries(f.wrongWordsByDimension)
            .filter(([, n]) => n > 0)
            .map(([d]) => dimLabel(d));
          return `${cell(f.form)} ${f.exact ? '✓' : wrong.length ? `✗ ${wrong.join(', ')}` : '≈ (spacing or punctuation)'}`;
        });
        L.push(`| ${cell(glosses.get(id) ?? id)} | **${cell(ref)}** | ${cells.join(' | ')} | |`);
      }
      L.push('');
    }
  }

  // B. Alternatives.
  const alts = set.items.filter((i) => i.task === 'draft.alternatives');
  if (alts.length) {
    L.push(
      '## B. Other correct answers (English to Yoruba)',
      '',
      'The model sees the English and the reference Yoruba and lists other answers a fluent speaker would accept. Judge each: correct and natural, or not.',
      '',
      `| Eval | English | Reference | Plan also accepts | ${ids.join(' | ')} | Your judgement |`,
      `|---|---|---|---|${ids.map(() => '---').join('|')}|---|`,
    );
    for (const i of alts) {
      const cells = reports.map((rep) => {
        const r = result(rep, i.evalId);
        if (!r?.ok) return failed(r);
        const a = (r.output as { alternatives?: string[] }).alternatives ?? [];
        return a.length ? a.map(cell).join('<br>') : '(none)';
      });
      L.push(
        `| ${i.evalId.replace(/^yo\.alt\./, '')} | ${cell(String(i.input.source))} | **${cell(String(i.input.answer))}** | ${(i.expected?.alternatives ?? []).map(cell).join('<br>')} | ${cells.join(' | ')} | |`,
      );
    }
    L.push('');
  }

  // C. Free sentences.
  const sents = set.items.filter((i) => i.task === 'draft.sentence');
  if (sents.length) {
    L.push('## C. Free sentences', '', 'Rate each 1–5 for tones, naturalness and meaning.', '');
    for (const i of sents) {
      L.push(`### ${i.evalId}`, '');
      for (const rep of reports) {
        const r = result(rep, i.evalId);
        L.push(`**${rep.candidate.id}**`, '');
        if (!r?.ok) {
          L.push(failed(r), '');
          continue;
        }
        L.push('| Yoruba | English | Items used | Rating |', '|---|---|---|---|');
        for (const s of (
          r.output as {
            sentences?: { text: string; meaning: string; learningItemIds?: string[] }[];
          }
        ).sentences ?? []) {
          L.push(
            `| ${cell(s.text)} | ${cell(s.meaning)} | ${(s.learningItemIds ?? []).join(', ')} | |`,
          );
        }
        L.push('');
      }
    }
  }
  return L.join('\n') + '\n';
}
