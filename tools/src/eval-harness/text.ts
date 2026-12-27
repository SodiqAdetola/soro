// The text eval harness (R-12, T134; research A14, A16). It runs an eval set through one or more
// candidate provider/model pairs and scores each on:
//   - mark accuracy per profile dimension (for example tone and underdot), from items whose
//     reference is the fully marked text: the candidate's text is lined up with the reference
//     word by word (by letters, ignoring marks and punctuation), and each pair is compared by the
//     engine's own grader with every dimension strict. Missing and extra words, and missing
//     placeholders such as "…", are reported apart from wrong marks (decided 2026-12-26), so a
//     dropped word is never counted as a tone or underdot error;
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

/** A text scored against its reference. */
export type MarkScore = {
  /** Words in the reference (placeholders not counted). */
  words: number;
  /** Reference words lined up with a word of the text: the only words whose marks are compared. */
  comparedWords: number;
  /** Per dimension, compared words whose marks differ (a letter difference counts in every one). */
  wrongWordsByDimension: Record<string, number>;
  /** Reference words with no counterpart in the text, and text words with none in the reference. */
  missingWords: string[];
  extraWords: string[];
  /** Placeholders in the reference (such as "…" in "Orúkọ mi ni …") the text leaves out. */
  missingPlaceholders: string[];
  exact: boolean;
};

/** A drafted form scored against its approved form. */
export type FormScore = MarkScore & { learningItemId: string; form?: string; reference: string };

/** Word totals behind a task's mark accuracy. */
export type WordCounts = {
  referenceWords: number;
  comparedWords: number;
  missingWords: number;
  extraWords: number;
  missingPlaceholders: number;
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
  /** Mark items only: the candidate's corrected text and its score. */
  corrected?: string;
  mark?: MarkScore;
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
  /** Mark items only: 1 − (compared words wrong in the dimension ÷ compared words), per
   * dimension; missing and extra words are in `markWords`, not here. */
  markAccuracy?: Record<string, number>;
  markWords?: WordCounts;
  exactMatchRate?: number;
  /** `draft.item` with expected forms: the same for the drafted forms against the approved ones
   * (a missing form, or a failed call, counts every word as missing), and the share exactly
   * right (every word present and correctly marked). */
  formMarkAccuracy?: Record<string, number>;
  formWords?: WordCounts;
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

/** Every reference word missing: for a failed call or a form the model left out. */
export function allMissing(reference: string, profile: LanguageProfile): MarkScore {
  const { words, placeholders } = splitWords(reference, profile);
  return {
    words: words.length,
    comparedWords: 0,
    wrongWordsByDimension: Object.fromEntries(profile.dimensions.map((d) => [d.id, 0])),
    missingWords: words.map((w) => w.text),
    extraWords: [],
    missingPlaceholders: placeholders,
    exact: false,
  };
}

const PLACEHOLDER = /^(?:…|\.{3}|_{2,}|—)$/u;

/** A text's words, each with its letters alone (no marks, punctuation or case) for lining up,
 * and its placeholders. Tokens with no letters that are not placeholders are dropped. */
function splitWords(text: string, profile: LanguageProfile) {
  const marks = new Set(profile.dimensions.flatMap((d) => d.marks.combining));
  const words: { text: string; key: string }[] = [];
  const placeholders: string[] = [];
  for (const t of tokenize(text, profile)) {
    const key = [...t.text.normalize('NFD')]
      .filter((c) => !marks.has(c))
      .join('')
      .replace(/[^\p{L}\p{N}]/gu, '')
      .toLowerCase();
    if (key) words.push({ text: t.text, key });
    else if (PLACEHOLDER.test(t.text.trim())) placeholders.push(t.text.trim());
  }
  return { words, placeholders };
}

/** Index pairs of a longest common subsequence of `a` and `b`. */
function lcsPairs(a: readonly string[], b: readonly string[]): [number, number][] {
  const t = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      t[i]![j] = a[i] === b[j] ? t[i + 1]![j + 1]! + 1 : Math.max(t[i + 1]![j]!, t[i]![j + 1]!);
    }
  }
  const out: [number, number][] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) out.push([i++, j++]);
    else if (t[i + 1]![j]! >= t[i]![j + 1]!) i++;
    else j++;
  }
  return out;
}

/** Scores `actual` against the reference: words are lined up by their letters, the marks of each
 * pair are compared by the engine's grader (every dimension strict), and missing words, extra
 * words and missing placeholders are reported on their own. */
export function markErrors(actual: string, reference: string, profile: LanguageProfile): MarkScore {
  initEngine();
  const strict = Object.fromEntries(profile.dimensions.map((d) => [d.id, 'strict' as const]));
  const ref = splitWords(reference, profile);
  const got = splitWords(actual, profile);
  const pairs = lcsPairs(
    ref.words.map((w) => w.key),
    got.words.map((w) => w.key),
  );
  const byDim: Record<string, number> = Object.fromEntries(
    profile.dimensions.map((d) => [d.id, 0]),
  );
  for (const [i, j] of pairs) {
    const r = validateAnswer({
      input: got.words[j]!.text,
      accepted: [ref.words[i]!.text],
      profile,
      strictness: strict,
      ignoreCaseAndPunctuation: true,
    });
    if (!('outcome' in r)) {
      // The engine is unavailable (its start-up self-check failed): count the pair wrong.
      for (const d of profile.dimensions) byDim[d.id]! += 1;
      continue;
    }
    const letter = r.differences.some((d) => d.kind === 'letter');
    for (const dim of profile.dimensions) {
      if (letter || r.differences.some((d) => d.dimensionId === dim.id)) byDim[dim.id]! += 1;
    }
  }
  const matchedRef = new Set(pairs.map(([i]) => i));
  const matchedGot = new Set(pairs.map(([, j]) => j));
  const missingWords = ref.words.filter((_, i) => !matchedRef.has(i)).map((w) => w.text);
  const extraWords = got.words.filter((_, j) => !matchedGot.has(j)).map((w) => w.text);
  const left = [...got.placeholders];
  const missingPlaceholders = ref.placeholders.filter((p) => {
    const k = left.indexOf(p);
    if (k < 0) return true;
    left.splice(k, 1);
    return false;
  });
  return {
    words: ref.words.length,
    comparedWords: pairs.length,
    wrongWordsByDimension: byDim,
    missingWords,
    extraWords,
    missingPlaceholders,
    exact:
      !missingWords.length &&
      !extraWords.length &&
      !missingPlaceholders.length &&
      Object.values(byDim).every((n) => n === 0),
  };
}

/** Mark accuracy per dimension over compared words, and the word totals, of several scores. */
function summarizeMarks(
  scores: readonly MarkScore[],
  profile: LanguageProfile,
): { accuracy: Record<string, number>; counts: WordCounts; exactRate: number } {
  const compared = scores.reduce((s, m) => s + m.comparedWords, 0);
  return {
    accuracy: Object.fromEntries(
      profile.dimensions.map((d) => [
        d.id,
        round(
          compared
            ? 1 - scores.reduce((s, m) => s + (m.wrongWordsByDimension[d.id] ?? 0), 0) / compared
            : 0,
        ),
      ]),
    ),
    counts: {
      referenceWords: scores.reduce((s, m) => s + m.words, 0),
      comparedWords: compared,
      missingWords: scores.reduce((s, m) => s + m.missingWords.length, 0),
      extraWords: scores.reduce((s, m) => s + m.extraWords.length, 0),
      missingPlaceholders: scores.reduce((s, m) => s + m.missingPlaceholders.length, 0),
    },
    exactRate: scores.length ? round(scores.filter((m) => m.exact).length / scores.length) : 0,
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
      results.push({
        ...base,
        output: r.value,
        corrected,
        mark: markErrors(corrected, item.reference, opts.profile),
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
          : allMissing(reference, opts.profile);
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
      // A failed call counts every reference word as missing.
      const m = summarizeMarks(
        marked.map(
          (i) =>
            rs.find((r) => r.evalId === i.evalId)?.mark ?? allMissing(i.reference!, opts.profile),
        ),
        opts.profile,
      );
      summary.markAccuracy = m.accuracy;
      summary.markWords = m.counts;
      summary.exactMatchRate = m.exactRate;
    }
    const withForms = opts.set.items.filter((i) => i.task === task && i.expected?.forms);
    if (task === 'draft.item' && withForms.length) {
      // A failed call counts every form as missing.
      const scores: FormScore[] = withForms.flatMap(
        (i) =>
          rs.find((r) => r.evalId === i.evalId)?.forms ??
          Object.entries(i.expected!.forms!).map(([learningItemId, reference]) => ({
            learningItemId,
            reference,
            ...allMissing(reference, opts.profile),
          })),
      );
      const m = summarizeMarks(scores, opts.profile);
      summary.formMarkAccuracy = m.accuracy;
      summary.formWords = m.counts;
      summary.formExactRate = m.exactRate;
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
    row(`Words and phrases: ${dimLabel(d)} marks right (of words compared)`, (r) =>
      pct(r.tasks['draft.item']?.formMarkAccuracy?.[d]),
    );
  }
  row('Words and phrases: words compared / missing / extra', (r) => {
    const c = r.tasks['draft.item']?.formWords;
    return c
      ? `${c.comparedWords} of ${c.referenceWords} / ${c.missingWords} / ${c.extraWords}`
      : '';
  });
  row('Words and phrases: placeholders (…) left out', (r) =>
    String(r.tasks['draft.item']?.formWords?.missingPlaceholders ?? ''),
  );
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
      '✓ = exactly the approved form. Otherwise: ✗ for each mark dimension wrong on a word both have, and any missing or extra word or left-out placeholder, reported separately.',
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
          if (f.exact) return `${cell(f.form)} ✓`;
          const notes = [
            ...Object.entries(f.wrongWordsByDimension)
              .filter(([, n]) => n > 0)
              .map(([d]) => `✗ ${dimLabel(d)}`),
            ...(f.missingWords.length ? [`missing word: ${f.missingWords.join(' ')}`] : []),
            ...(f.extraWords.length ? [`extra word: ${f.extraWords.join(' ')}`] : []),
            ...(f.missingPlaceholders.length
              ? [`missing placeholder: ${f.missingPlaceholders.join(' ')}`]
              : []),
          ];
          return `${cell(f.form)} (${cell(notes.join('; ') || 'punctuation only')})`;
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
