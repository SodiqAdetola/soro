// The blind text-to-speech check (R-13, T135). Candidate clips are renamed and shuffled so the
// rater cannot tell provider or voice apart; the key that maps each blind clip back to its
// candidate is written outside the rater's folder. Scoring applies the pass bar fixed in
// `evals/tts/<code>/bar.json` before rating starts, and the hard gate: a candidate that gets any
// tone or vowel wrong in a minimal-pair group fails, however natural it sounds (FR-082).
import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export type TtsTestItem = {
  itemId: string;
  /** The fully marked displayed text. */
  text: string;
  kind: 'word' | 'sentence';
  /** Items in the same minimal-pair group differ only in tone or in an underdot. */
  group?: string;
};

export type TtsTestSet = { languageCode: string; verifiedBy: string[]; items: TtsTestItem[] };

export type BlindKeyEntry = { candidate: string; itemId: string; variant: string; file: string };
export type BlindKey = { createdAt: string; clips: Record<string, BlindKeyEntry> };

/** One row of the rater's sheet. Tone and vowel are 1 (right) or 0 (wrong); naturalness and
 * clarity at slow speed (0.7×) are 1–5. */
export type BlindRating = {
  clipId: string;
  tone: number;
  vowel: number;
  naturalness: number;
  clarity: number;
  rater: string;
};

export type PassBar = {
  status: 'proposed' | 'fixed';
  fixedAt?: string;
  fixedBy?: string;
  minToneAccuracy: number;
  minVowelAccuracy: number;
  minNaturalness: number;
  minClarity: number;
};

const AUDIO = /\.(wav|flac|mp3|m4a|ogg)$/i;

/** Clips are `<clipsDir>/<candidate>/<itemId>[.<variant>].<ext>`; the variant names the speech
 * input (`text` by default, or `phonemes`, FR-084). */
export function prepareBlind(opts: {
  clipsDir: string;
  testSet: TtsTestSet;
  outDir: string;
  keyFile: string;
  now: Date;
  random?: (n: number) => Buffer;
}): { clips: number; sheet: string; key: string } {
  const rand = opts.random ?? randomBytes;
  const rel = path.relative(path.resolve(opts.outDir), path.resolve(opts.keyFile));
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
    throw new Error("the key must be kept outside the rater's folder");
  }
  const known = new Map(opts.testSet.items.map((i) => [i.itemId, i]));
  const entries: (BlindKeyEntry & { text: string })[] = [];
  for (const candidate of readdirSync(opts.clipsDir, { withFileTypes: true })) {
    if (!candidate.isDirectory()) continue;
    for (const f of readdirSync(path.join(opts.clipsDir, candidate.name))) {
      if (!AUDIO.test(f)) continue;
      const stem = f.replace(AUDIO, '');
      const item = [...known.keys()]
        .filter((id) => stem === id || stem.startsWith(`${id}.`))
        .sort((a, b) => b.length - a.length)[0];
      if (!item) throw new Error(`${candidate.name}/${f} is not in the test set`);
      const variant = stem === item ? 'text' : stem.slice(item.length + 1);
      entries.push({
        candidate: candidate.name,
        itemId: item,
        variant,
        file: path.join(candidate.name, f),
        text: known.get(item)!.text,
      });
    }
  }
  // Shuffle by sorting on fresh random keys, so order says nothing about the candidate.
  const shuffled = entries
    .map((e) => ({ e, k: rand(8).toString('hex') }))
    .sort((a, b) => (a.k < b.k ? -1 : 1))
    .map((x) => x.e);
  const clipsOut = path.join(opts.outDir, 'clips');
  mkdirSync(clipsOut, { recursive: true });
  const key: BlindKey = { createdAt: opts.now.toISOString(), clips: {} };
  const rows = ['clipId,text,tone (1/0),vowel (1/0),naturalness (1-5),clarity at 0.7x (1-5),rater'];
  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
  for (const e of shuffled) {
    let clipId = rand(4).toString('hex');
    while (key.clips[clipId]) clipId = rand(4).toString('hex');
    copyFileSync(
      path.join(opts.clipsDir, e.file),
      path.join(clipsOut, `${clipId}${path.extname(e.file).toLowerCase()}`),
    );
    key.clips[clipId] = {
      candidate: e.candidate,
      itemId: e.itemId,
      variant: e.variant,
      file: e.file,
    };
    rows.push([clipId, esc(e.text), '', '', '', '', ''].join(','));
  }
  const sheet = path.join(opts.outDir, 'ratings.csv');
  writeFileSync(sheet, rows.join('\n') + '\n');
  mkdirSync(path.dirname(opts.keyFile), { recursive: true });
  if (existsSync(opts.keyFile)) throw new Error(`${opts.keyFile} exists; never overwrite a key`);
  writeFileSync(opts.keyFile, JSON.stringify(key, null, 2) + '\n');
  return { clips: shuffled.length, sheet, key: opts.keyFile };
}

/** Parses the rater's sheet. Rows without every rating are refused. */
export function parseRatings(csv: string): BlindRating[] {
  const lines = csv.split(/\r?\n/).filter((l) => l.trim());
  const out: BlindRating[] = [];
  for (const line of lines.slice(1)) {
    const cells: string[] = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i]!;
      if (q && c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (q && c === '"') {
        q = false;
      } else if (q) {
        cur += c;
      } else if (c === '"') {
        q = true;
      } else if (c === ',') {
        cells.push(cur);
        cur = '';
      } else {
        cur += c;
      }
    }
    cells.push(cur);
    const [clipId, , tone, vowel, nat, clar, rater] = cells.map((c) => c.trim());
    const n = (s: string | undefined, lo: number, hi: number) => {
      const v = Number(s);
      if (!s || !Number.isInteger(v) || v < lo || v > hi) {
        throw new Error(`${clipId}: rating "${s ?? ''}" is not ${lo}–${hi}`);
      }
      return v;
    };
    out.push({
      clipId: clipId!,
      tone: n(tone, 0, 1),
      vowel: n(vowel, 0, 1),
      naturalness: n(nat, 1, 5),
      clarity: n(clar, 1, 5),
      rater: rater || 'unknown',
    });
  }
  return out;
}

export type CandidateScore = {
  candidate: string;
  variant: string;
  clips: number;
  toneAccuracy: number;
  vowelAccuracy: number;
  meanNaturalness: number;
  meanClarity: number;
  /** Minimal-pair items with a tone or vowel rated wrong (the hard gate). */
  minimalPairFailures: string[];
  passes: boolean;
  reasons: string[];
};

export function scoreBlind(opts: {
  testSet: TtsTestSet;
  key: BlindKey;
  ratings: BlindRating[];
  bar: PassBar;
}): CandidateScore[] {
  if (opts.bar.status !== 'fixed') {
    throw new Error('the pass bar is not fixed yet: fix it in bar.json before rating starts');
  }
  const items = new Map(opts.testSet.items.map((i) => [i.itemId, i]));
  const groups = new Map<string, { k: BlindKeyEntry; r: BlindRating }[]>();
  for (const r of opts.ratings) {
    const k = opts.key.clips[r.clipId];
    if (!k) throw new Error(`${r.clipId} is not in the key`);
    const g = `${k.candidate}\u0000${k.variant}`;
    groups.set(g, [...(groups.get(g) ?? []), { k, r }]);
  }
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
  return [...groups.values()]
    .map((rs) => {
      const { candidate, variant } = rs[0]!.k;
      const failures = [
        ...new Set(
          rs
            .filter((x) => items.get(x.k.itemId)?.group && (x.r.tone === 0 || x.r.vowel === 0))
            .map((x) => x.k.itemId),
        ),
      ].sort();
      const s = {
        candidate,
        variant,
        clips: rs.length,
        toneAccuracy: r4(mean(rs.map((x) => x.r.tone))),
        vowelAccuracy: r4(mean(rs.map((x) => x.r.vowel))),
        meanNaturalness: r4(mean(rs.map((x) => x.r.naturalness))),
        meanClarity: r4(mean(rs.map((x) => x.r.clarity))),
        minimalPairFailures: failures,
      };
      const reasons: string[] = [];
      if (failures.length) reasons.push('minimal pair wrong (hard gate)');
      if (s.toneAccuracy < opts.bar.minToneAccuracy) reasons.push('tone accuracy below the bar');
      if (s.vowelAccuracy < opts.bar.minVowelAccuracy) reasons.push('vowel accuracy below the bar');
      if (s.meanNaturalness < opts.bar.minNaturalness) reasons.push('naturalness below the bar');
      if (s.meanClarity < opts.bar.minClarity) reasons.push('clarity below the bar');
      return { ...s, passes: reasons.length === 0, reasons };
    })
    .sort((a, b) => a.candidate.localeCompare(b.candidate) || a.variant.localeCompare(b.variant));
}
