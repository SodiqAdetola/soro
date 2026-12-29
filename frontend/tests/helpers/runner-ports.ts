// In-memory fakes of every lesson runner port (spec 002 T003), built from a fixture course: no
// SQLite, no installed packs, no network. Each fake records what the runner asked of it.
import type { JumpAheadOutcome } from '../../src/lesson/jump-ahead-rules.ts';
import { jumpAheadOutcome } from '../../src/lesson/jump-ahead-rules.ts';
import type { ReportPayload } from '../../src/lesson/report-payload.ts';
import type {
  AttemptOutcomes,
  AttemptRecord,
  AttemptStore,
  LessonContent,
  LessonContentSource,
  LessonPorts,
  ReportSink,
  SettingsStore,
  SettingValue,
} from '../../src/lesson/runner/ports.ts';
import { fixtureOutline, packLessonContent, readFixture, type Fixture } from './packs.ts';
import { profile } from './profiles.ts';

export const synthetic = readFixture('zz-synthetic-dev');

export function fakeContent(fx: Fixture = synthetic, installed?: readonly string[]) {
  const outline = fixtureOutline(fx);
  const has = (id: string) =>
    (installed ? installed.includes(id) : true) && fx.lessons.some((l) => l.lessonId === id);
  const content = (lessonId: string): LessonContent => ({
    courseId: fx.course.courseId,
    outline,
    profile: profile(fx.course.targetLanguage),
    baseProfile: profile(fx.course.baseLanguage),
    speech: { source: 'none' },
    audio: false,
    packVersion: 1,
    lesson: packLessonContent(fx, lessonId),
    withdrawnItemIds: [],
    courseWithdrawn: new Set(),
    mediaUri: (item) => (item.mediaPath ? `mem://${item.mediaPath}` : undefined),
  });
  const source: LessonContentSource = {
    loadLesson: jest.fn(async (id: string) => (has(id) ? content(id) : null)),
    isInstalled: jest.fn(async (id: string) => has(id)),
    earlierMaterial: jest.fn(async (_c: LessonContent, ids: readonly string[]) => {
      const packs = ids.filter(has).map((id) => packLessonContent(fx, id));
      return {
        exercises: packs.flatMap((p) => p.exercises),
        items: packs.flatMap((p) => p.items),
        learningItems: packs.flatMap((p) => p.learningItems),
        mediaUri: (item: { mediaPath?: string | undefined }) =>
          item.mediaPath ? `mem://earlier/${item.mediaPath}` : undefined,
      };
    }),
  };
  return source;
}

export type SaveCall = { lessonId: string; record: AttemptRecord; outcomes?: AttemptOutcomes };

export function fakeAttempts(
  start: Record<string, AttemptRecord> = {},
  seenTips: readonly string[] = [],
) {
  const attempts = new Map(Object.entries(start));
  const saves: SaveCall[] = [];
  const tipsSeen = new Set<string>(seenTips);
  const store: AttemptStore & { saves: SaveCall[]; attempts: Map<string, AttemptRecord> } = {
    saves,
    attempts,
    loadAttempt: jest.fn(async (id: string) => attempts.get(id) ?? null),
    saveAttempt: jest.fn(async (lessonId, record, outcomes) => {
      // A copy, as a store that serialises would keep.
      const kept = JSON.parse(JSON.stringify(record)) as AttemptRecord;
      attempts.set(lessonId, kept);
      saves.push({ lessonId, record: kept, ...(outcomes ? { outcomes } : {}) });
    }),
    seenLearningItemIds: jest.fn(async () => new Set<string>()),
    seenTipIds: jest.fn(async () => new Set(tipsSeen)),
    markTipSeen: jest.fn(async (id: string) => void tipsSeen.add(id)),
    itemHistory: jest.fn(async () => []),
    attemptCount: jest.fn(async () => 0),
    completedLessons: jest.fn(async () => new Set<string>()),
    finishJumpAhead: jest.fn(async (outline, _lessonId, state): Promise<JumpAheadOutcome> =>
      jumpAheadOutcome(outline, state),
    ),
  };
  return store;
}

export function fakeSettings(start: Record<string, SettingValue> = {}) {
  const values = new Map(Object.entries(start));
  const store: SettingsStore & { values: Map<string, SettingValue> } = {
    values,
    getSetting: jest.fn(async <T extends SettingValue>(key: string, fallback: T) =>
      values.has(key) ? (values.get(key) as T) : fallback,
    ) as SettingsStore['getSetting'],
    setSetting: jest.fn(async (key: string, value: SettingValue) => void values.set(key, value)),
  };
  return store;
}

export function fakeReports(left = 20) {
  const queued: ReportPayload[] = [];
  const sink: ReportSink & { queued: ReportPayload[] } = {
    queued,
    leftToday: jest.fn(async () => left - queued.length),
    queue: jest.fn(async (p: ReportPayload) => {
      if (left - queued.length <= 0) return 'limit' as const;
      queued.push(p);
      return 'queued' as const;
    }),
  };
  return sink;
}

export function fakePorts(
  opts: {
    fx?: Fixture;
    installed?: readonly string[];
    attempts?: Record<string, AttemptRecord>;
    settings?: Record<string, SettingValue>;
    connected?: boolean;
    /** Tips already seen; by default every Tip, so no unit-start sheet opens. */
    seenTips?: readonly string[];
  } = {},
) {
  const fx = opts.fx ?? synthetic;
  const ports = {
    content: fakeContent(fx, opts.installed),
    attempts: fakeAttempts(opts.attempts, opts.seenTips ?? fx.tips.map((t) => t.tipId)),
    settings: fakeSettings(opts.settings),
    reports: fakeReports(),
    network: jest.fn(async () => ({ connected: opts.connected ?? true })),
    speech: {
      adapters: {},
      microphone: {
        get: jest.fn(async () => ({ granted: false, canAskAgain: true })),
        request: jest.fn(async () => ({ granted: false, canAskAgain: true })),
      },
    },
  } satisfies LessonPorts;
  return ports;
}
