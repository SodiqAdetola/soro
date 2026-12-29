// The app's lesson runner ports (spec 002 T005): the device's SQLite store, its installed and
// verified packs, the network, the microphone and the report outbox, each behind the port the
// runner expects (ports.ts). The runner itself never imports these modules.
import type { TrustedKey } from '@soro/content-schema';
import type { Db } from '../../db/index.ts';
import { currentNetwork } from '../../net/network.ts';
import {
  isLessonInstalled,
  loadInstalledCourses,
  loadInstalledLesson,
  mediaUriIn,
  type ContentDeps,
} from '../../packs/installed.ts';
import { getSetting, setSetting } from '../../settings/store.ts';
import { deviceMicrophone } from '../../speech/microphone.ts';
import { SPEECH_ADAPTERS } from '../../speech/routing.ts';
import {
  markTipSeen,
  saveAnswer,
  seenLearningItemIds,
  seenTipIds,
} from '../../sync/item-outcomes.ts';
import { loadAttempt, readProgress, saveAttempt } from '../../sync/local-progress.ts';
import { queueReport, reportsLeftToday } from '../../sync/reports.ts';
import { finishJumpAhead } from '../jump-ahead.ts';
import { earlierMaterial, itemHistory, lessonAttemptCount } from '../review.ts';
import type {
  AttemptStore,
  LessonContentSource,
  LessonPorts,
  NetworkPort,
  ReportSink,
  SettingsStore,
  SpeechPort,
} from './ports.ts';

export type AppContentDeps = {
  db: Db;
  /** Reads packs; recorded locations resolve against its documents folder (T302). */
  store: ContentDeps['source'];
  trustedKeys?: readonly TrustedKey[] | undefined;
};

/** Lessons from the installed, verified packs (T059, T061). */
export function appContentSource({ db, store, trustedKeys }: AppContentDeps): LessonContentSource {
  const deps = { db, source: store, ...(trustedKeys ? { trustedKeys } : {}) };
  return {
    async loadLesson(lessonId) {
      const found = await loadInstalledLesson(deps, lessonId);
      if (!found) return null;
      const { course, lesson } = found;
      return {
        courseId: course.courseId,
        outline: course.outline,
        profile: course.profile,
        baseProfile: course.baseProfile,
        speech: course.speech,
        audio: course.audio,
        packVersion: lesson.pack.manifest.packVersion,
        lesson: lesson.pack.lesson,
        withdrawnItemIds: lesson.pack.withdrawnItemIds,
        courseWithdrawn: course.withdrawn,
        mediaUri: mediaUriIn(lesson.dir),
      };
    },
    isInstalled: (lessonId) => isLessonInstalled(db, lessonId),
    async earlierMaterial(content, lessonIds) {
      // Earlier units' installed packs, read from local storage only (T276).
      const course = (await loadInstalledCourses(deps)).find(
        (c) => c.courseId === content.courseId,
      );
      if (!course)
        return { exercises: [], items: [], learningItems: [], mediaUri: () => undefined };
      const m = earlierMaterial(course, [...lessonIds]);
      return {
        exercises: m.exercises,
        items: m.items,
        learningItems: m.learningItems,
        mediaUri: (item) => {
          const dir = item.itemId ? m.itemDirs.get(item.itemId) : undefined;
          return dir ? mediaUriIn(dir)(item) : undefined;
        },
      };
    },
  };
}

/** Attempts, item history and Tips in SQLite (FR-036, FR-071). */
export function appAttemptStore(db: Db): AttemptStore {
  return {
    loadAttempt: (lessonId) => loadAttempt(db, lessonId),
    saveAttempt: (lessonId, record, outcomes) =>
      outcomes ? saveAnswer(db, lessonId, record, outcomes) : saveAttempt(db, lessonId, record),
    seenLearningItemIds: (courseId) => seenLearningItemIds(db, courseId),
    seenTipIds: () => seenTipIds(db),
    markTipSeen: (tipId) => markTipSeen(db, tipId),
    itemHistory: (courseId) => itemHistory(db, courseId),
    attemptCount: (lessonId) => lessonAttemptCount(db, lessonId),
    completedLessons: async () => (await readProgress(db)).completed,
    finishJumpAhead: (outline, lessonId, state) => finishJumpAhead(db, outline, lessonId, state),
  };
}

export function appSettingsStore(db: Db): SettingsStore {
  return {
    getSetting: (key, fallback) => getSetting(db, key, fallback),
    setSetting: (key, value) => setSetting(db, key, value),
  };
}

/** The device's report outbox, with its daily limit (T280). */
export function appReportSink(db: Db): ReportSink {
  return {
    leftToday: () => reportsLeftToday(db),
    queue: (payload) => queueReport(db, payload),
  };
}

export const appSpeech: SpeechPort = { adapters: SPEECH_ADAPTERS, microphone: deviceMicrophone };

export function appLessonPorts(
  deps: AppContentDeps,
  overrides: { network?: NetworkPort; speech?: Partial<SpeechPort> } = {},
): LessonPorts {
  return {
    content: appContentSource(deps),
    attempts: appAttemptStore(deps.db),
    settings: appSettingsStore(deps.db),
    reports: appReportSink(deps.db),
    network: overrides.network ?? currentNetwork,
    speech: { ...appSpeech, ...overrides.speech },
  };
}
