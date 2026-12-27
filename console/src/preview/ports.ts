// The course preview's lesson runner ports (spec 002 T088; US8; FR-031, FR-032; research D2, O2).
// The learner app's own runner plays the lesson, so the preview is the real thing; these ports
// make it a new learner on this computer who records nothing:
// - content: the lesson as its pack carries it, from the bridge (read-only); its pictures and
//   clips fetched once, with the console token, and played from blob: URLs;
// - attempts: in memory, starting empty with no history, so a review node uses its no-history
//   fallback; nothing is kept after the preview closes;
// - settings: in memory, speaking off (a desktop preview has no microphone);
// - reports and network: send nothing.
import type { CourseOutline, PackLesson } from '@soro/content-schema';
import { loadProfile, type LanguageProfile } from '@soro/engine';
import {
  jumpAheadOutcome,
  type AttemptRecord,
  type LessonContent,
  type LessonPorts,
  type SettingValue,
} from '@soro/frontend/lesson/runner';
import type { ReviewGateway } from '../gateway/review.ts';

/** The learner app's setting keys the preview sets (settings/keys.ts, speech/availability.ts). */
const SPEAKING = 'speaking';

type MediaRef = { itemId?: string; mediaPath?: string | undefined };

export function previewPorts(
  review: ReviewGateway,
  courseId: string,
  deps: { createObjectURL?: (b: Blob) => string } = {},
): LessonPorts & { dispose(): void } {
  const toUrl = deps.createObjectURL ?? ((b: Blob) => URL.createObjectURL(b));
  const urls: string[] = [];
  const attempts = new Map<string, AttemptRecord>();
  const tipsSeen = new Set<string>();
  const settings = new Map<string, SettingValue>([[SPEAKING, false]]);
  let outline:
    | Promise<{
        outline: CourseOutline;
        target: LanguageProfile;
        base: LanguageProfile;
        audio: boolean;
      } | null>
    | undefined;

  const profile = (raw: unknown) => {
    const r = loadProfile(raw);
    if (!r.ok) throw new Error('profile');
    return r.value;
  };
  const getOutline = () =>
    (outline ??= review.previewOutline(courseId).then((r) => {
      const d = r.outcome.data;
      if (!r.outcome.ok || !d) return null;
      return {
        outline: d.outline as unknown as CourseOutline,
        target: profile(d.profiles.target),
        base: profile(d.profiles.base),
        audio: d.audio,
      };
    }));

  /** Fetches every picture and clip a lesson uses, and resolves each to a blob: URL. */
  async function mediaFor(
    items: PackLesson['items'],
  ): Promise<(item: MediaRef) => string | undefined> {
    const map = new Map<string, string>();
    await Promise.all(
      items
        .filter((i) => i.mediaPath)
        .map(async (i) => {
          const blob = await review.media(
            `/local/v1/media/item/${encodeURIComponent(i.itemId)}/${i.version}`,
          );
          if (blob) {
            const u = toUrl(blob);
            urls.push(u);
            map.set(i.itemId, u);
          }
        }),
    );
    return (item) => (item.itemId ? map.get(item.itemId) : undefined);
  }

  async function lesson(lessonId: string): Promise<PackLesson | null> {
    const r = await review.previewLesson(courseId, lessonId);
    return r.outcome.ok && r.outcome.data ? (r.outcome.data as PackLesson) : null;
  }

  return {
    content: {
      async loadLesson(lessonId) {
        const o = await getOutline();
        const l = o ? await lesson(lessonId) : null;
        if (!o || !l) return null;
        const content: LessonContent = {
          courseId,
          outline: o.outline,
          profile: o.target,
          baseProfile: o.base,
          speech: { source: 'none' },
          audio: o.audio,
          packVersion: 0,
          lesson: l,
          withdrawnItemIds: [],
          courseWithdrawn: new Set(),
          mediaUri: await mediaFor(l.items),
        };
        return content;
      },
      isInstalled: async () => true,
      async earlierMaterial(_content, lessonIds) {
        const packs = (await Promise.all(lessonIds.map(lesson))).filter(
          (p): p is PackLesson => !!p,
        );
        const items = packs.flatMap((p) => p.items);
        return {
          exercises: packs.flatMap((p) => p.exercises),
          items,
          learningItems: packs.flatMap((p) => p.learningItems),
          mediaUri: await mediaFor(items),
        };
      },
    },
    attempts: {
      loadAttempt: async (id) => attempts.get(id) ?? null,
      saveAttempt: async (id, record) => void attempts.set(id, record),
      seenLearningItemIds: async () => new Set(),
      seenTipIds: async () => new Set(tipsSeen),
      markTipSeen: async (id) => void tipsSeen.add(id),
      itemHistory: async () => [],
      attemptCount: async () => 0,
      completedLessons: async () => new Set(),
      finishJumpAhead: async (o, _lessonId, state) => jumpAheadOutcome(o, state),
    },
    settings: {
      getSetting: async <T extends SettingValue>(key: string, fallback: T) =>
        settings.has(key) ? (settings.get(key) as T) : fallback,
      setSetting: async (key, value) => void settings.set(key, value),
    },
    reports: { leftToday: async () => 20, queue: async () => 'queued' },
    network: async () => ({ connected: true }),
    speech: {
      adapters: {},
      microphone: {
        get: async () => ({ granted: false, canAskAgain: false }),
        request: async () => ({ granted: false, canAskAgain: false }),
      },
    },
    dispose() {
      for (const u of urls.splice(0)) URL.revokeObjectURL?.(u);
    },
  };
}
