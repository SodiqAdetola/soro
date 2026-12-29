// The world of the unit-journey test (spec 002 FR-045, T128): everything Soro reads and writes for
// one designed unit of a synthetic course, in a temporary folder that nothing else uses.
//
//   repo/     this repository as `soro` sees it: links to its folders, with its own copy of
//             `content/` and `ai/`, where the synthetic language is routed to the fake providers
//             (providers.ts) at real prices, and no exercise template is approved
//   private/  the private content repository, on a branch, with a remote beside it (remote.git)
//   control.json  what should go wrong next (Control)
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { designHash } from '@soro/content-schema';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
export const COURSE = 'zz-journey';
export const UNIT = 'u1';
export const LANGUAGE = 'zz-synthetic';
export const BASE = 'en';
export const REVIEWER = 'rev-zz-01';

/** What the fake providers and backend do next; read again on every call. */
export type Control = {
  /** Text drafting: answer, never answer, or cut off the last batch of sentences (once). */
  text?: 'ok' | 'hold' | 'cut';
  /** Voicing: the number of calls that answer before one never does. */
  voiceHoldAfter?: number;
  /** Texts voiced with no pause before the word, for this many calls each. */
  noPause?: Record<string, number>;
  /** A backend function that is unavailable. */
  refuse?: string;
};

export const controlFile = (base: string) => path.join(base, 'control.json');
export const stateFile = (base: string) => path.join(base, 'providers.json');

export const paths = (base: string) => ({
  repo: path.join(base, 'repo'),
  private: path.join(base, 'private'),
  remote: path.join(base, 'remote.git'),
  courses: path.join(base, 'private/content/courses'),
  drafts: path.join(base, 'private/content/drafts'),
  course: path.join(base, 'private/content/courses', COURSE),
  runs: path.join(base, 'private/content/drafts', COURSE),
  cache: path.join(base, 'cache'),
  costLog: path.join(base, 'ai-calls.jsonl'),
});

type Json = Record<string, unknown>;
const read = (f: string) => JSON.parse(readFileSync(f, 'utf8')) as Json;
const write = (f: string, v: unknown) => {
  mkdirSync(path.dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify(v, null, 2) + '\n');
};
const git = (dir: string, ...args: string[]) =>
  execFileSync('git', ['-C', dir, ...args], { stdio: ['ignore', 'pipe', 'inherit'] }).toString();

/** The unit's nine words and phrases, three to a lesson. */
export const ITEMS = [
  ['phrase', 'good morning'],
  ['phrase', 'good evening'],
  ['phrase', 'thank you'],
  ['phrase', 'welcome home'],
  ['phrase', 'see you tomorrow'],
  ['word', 'water'],
  ['word', 'house'],
  ['word', 'friend'],
  ['word', 'bread'],
].map(([kind, gloss], k) => ({ id: `li.${UNIT}.${k}`, kind: kind!, gloss: gloss! }));

const approval = (part: object, spineSection?: object) => ({
  contentHash: designHash(part),
  ...(spineSection ? { spineSectionHash: designHash(spineSection) } : {}),
  approvedBy: REVIEWER,
  approvedAt: '2026-12-04T00:00:00Z',
});

export function buildWorld(): string {
  const base = mkdtempSync(path.join(tmpdir(), 'soro-journey-'));
  const p = paths(base);

  mkdirSync(p.repo);
  for (const f of readdirSync(repoRoot)) {
    if (['ai', 'content', '.git', '.test-stack'].includes(f)) continue;
    symlinkSync(path.join(repoRoot, f), path.join(p.repo, f));
  }
  for (const d of ['ai/config', 'ai/prompts', 'content']) {
    cpSync(path.join(repoRoot, d), path.join(p.repo, d), { recursive: true });
  }
  symlinkSync(path.join(repoRoot, 'ai/src'), path.join(p.repo, 'ai/src'));
  write(path.join(p.repo, 'content/templates/templates.json'), { templates: [] });
  const lang = path.join(p.repo, 'content/languages', LANGUAGE);
  const neon = { provider: 'google', model: 'gemini-4-neon' };
  write(path.join(lang, 'ai-routing.json'), {
    languageCode: LANGUAGE,
    tasks: { 'draft.item': neon, 'draft.sentence': neon },
  });
  write(path.join(lang, 'tts.json'), {
    ...read(path.join(lang, 'tts.json')),
    model: 'gemini-3.8-flash-tts',
    pronunciation: { carrierPhrase: 'שש… {word}.', takes: 2 },
  });

  const spineUnit = (id: string, order: number, canDo: string) => ({
    spineUnitId: id,
    order,
    canDo,
    scenarioBrief: 'Meeting a neighbour.',
    points: 10,
    benchmarks: [{ source: 'cefr-cv-2020', ref: 'Conversation' }],
  });
  const spineSections: Json[] = [
    {
      spineSectionId: 'sp.s1',
      order: 1,
      cefrLevel: 'A1',
      units: [
        spineUnit('sp.u1', 1, 'Can greet people.'),
        spineUnit('sp.u2', 2, 'Can name things at home.'),
      ],
    },
    {
      spineSectionId: 'sp.s2',
      order: 2,
      cefrLevel: 'A1',
      units: [spineUnit('sp.u3', 1, 'Can ask for things.')],
    },
  ];
  for (const s of spineSections) s.approvals = [approval(s)];
  const settings: Json = {
    bands: [{ cefrLevel: 'A1', fromScore: 0 }],
    jumpAhead: { questions: 20, passShare: 0.85, minAnswered: 10 },
    sectionReview: { questions: 20 },
  };
  settings.approvals = [approval(settings)];
  const spine = { spineId: 'journey-spine', version: '1.0.0', sections: spineSections, settings };
  write(path.join(p.private, 'content/spine/spine.json'), spine);

  // Units after the first, in the plan and never started, as in a real course (2026-12-29).
  const laterUnit = (unitId: string, order: number, spineUnitId: string) => {
    const targetItems = ['lamp', 'chair', 'table', 'spoon', 'plate', 'door'].map((gloss, k) => ({
      learningItemId: `li.${unitId}.${k}`,
      kind: k < 3 ? 'phrase' : 'word',
      gloss: `${gloss} (${unitId})`,
      prerequisites: [],
    }));
    return {
      unitId,
      order,
      spineUnitId,
      stage: 'mixed',
      canDo: `Name what is in the house (${unitId}).`,
      scenario: 'You show a neighbour around your house.',
      targetItems,
      recycledItems: [ITEMS[0]!.id],
      keyPhraseIds: [targetItems[0]!.learningItemId],
      tips: [],
      lessonCount: 3,
      sentenceRules: { target: 18, minPeople: 0, minTimesOfDay: 0, minExchanges: 0 },
      note: 'Not started.',
    };
  };
  const sections: Json[] = [
    {
      sectionId: 's1',
      order: 1,
      spineSectionId: 'sp.s1',
      units: [
        {
          unitId: UNIT,
          order: 1,
          spineUnitId: 'sp.u1',
          stage: 'mixed',
          canDo: 'Greet a neighbour and thank them.',
          scenario: 'A neighbour brings bread to your house.',
          targetItems: ITEMS.map((i) => ({
            learningItemId: i.id,
            kind: i.kind,
            gloss: i.gloss,
            prerequisites: [],
          })),
          recycledItems: [],
          keyPhraseIds: [ITEMS[0]!.id],
          tips: [],
          lessonCount: 3,
          // The synthetic profile has no people, times of day or replies to ask for.
          sentenceRules: { target: 18, minPeople: 0, minTimesOfDay: 0, minExchanges: 0 },
          note: 'A short synthetic unit.',
        },
        laterUnit('u2', 2, 'sp.u2'),
      ],
    },
    {
      sectionId: 's2',
      order: 2,
      spineSectionId: 'sp.s2',
      units: [laterUnit('u3', 1, 'sp.u3')],
    },
  ];
  const planOf = (list: Json[]) => ({
    courseId: COURSE,
    spineId: 'journey-spine',
    version: '0.1.0',
    sections: list.map((s, i) => ({ ...s, approvals: [approval(s, spineSections[i])] })),
  });
  write(path.join(p.course, 'plan.json'), planOf(sections));
  // The same course planned with its first unit only, for the journey's last step: a plan whose
  // every unit is ready.
  write(
    path.join(base, 'plan-of-one-unit.json'),
    planOf([{ ...sections[0], units: (sections[0]!.units as Json[]).slice(0, 1) }]),
  );
  write(path.join(p.course, 'course.json'), {
    courseId: COURSE,
    targetLanguage: LANGUAGE,
    baseLanguage: BASE,
    version: '1.0.0',
    spineId: 'journey-spine',
    sections: [],
  });
  for (const f of ['items', 'learning-items', 'sentences', 'lessons', 'exercises', 'tips']) {
    write(path.join(p.course, `${f}.json`), []);
  }
  mkdirSync(p.runs, { recursive: true });
  writeFileSync(path.join(p.runs, '.gitkeep'), '');
  mkdirSync(p.cache);

  execFileSync('git', ['init', '-q', '--bare', p.remote]);
  git(p.private, 'init', '-q', '-b', 'unit-journey');
  git(p.private, 'config', 'user.name', 'journey');
  git(p.private, 'config', 'user.email', 'journey@example.invalid');
  git(p.private, 'config', 'commit.gpgsign', 'false');
  git(p.private, 'remote', 'add', 'origin', p.remote);
  git(p.private, 'add', '.');
  git(p.private, 'commit', '-q', '-m', 'approved design');
  git(p.private, 'push', '-q', '-u', 'origin', 'unit-journey');

  write(controlFile(base), {});
  write(stateFile(base), { drafts: 0, noPause: {}, voiced: 0 });
  return base;
}
