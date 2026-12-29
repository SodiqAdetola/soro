// Spec 002 T089 (research O2; FR-031): every exercise type of the fixture course renders through
// react-native-web in the preview, on the learner app's own runner. Each exercise is reached by a
// preview attempt positioned at it; it must render, not be skipped as unrenderable. Speaking
// exercises are replaced, as for a learner with speaking off.
import { createLessonSession } from '@soro/engine';
import { render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@soro/frontend/theme';
import { LessonRunner } from '@soro/frontend/lesson/runner';
import { AuthProvider, useAuth } from '../src/auth/AuthProvider.tsx';
import { ConsoleI18nProvider } from '../src/i18n/index.ts';
import { previewPorts } from '../src/preview/ports.ts';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { COURSE_ID, exercises, lessons, packLesson, previewRoutes } from './fixture-course.ts';
import { CONFIG, fakeAuthClient, fakeBridge, ok, REVIEWER, withConsoleToken } from './helpers.tsx';

const METRICS = {
  frame: { x: 0, y: 0, width: 1280, height: 800 },
  insets: { top: 0, bottom: 0, left: 0, right: 0 },
};
const SPEAKING = new Set(['listenRepeat', 'readAloud', 'speakTranslation', 'dialogueRespond']);

/** One exercise of each type a lesson includes (a type that only replaces another is reached
 * through it), with its lesson. */
const cases = [...new Set(exercises.map((e) => e.type))].flatMap((type) => {
  const isType = (id: string) => exercises.find((e) => e.exerciseId === id)?.type === type;
  const lesson = lessons.find((l) => l.exerciseIds.some(isType));
  return lesson
    ? [{ type, lessonId: lesson.lessonId, exerciseId: lesson.exerciseIds.find(isType)! }]
    : [];
});

let ports: ReturnType<typeof previewPorts> | undefined;
function Runner({ lessonId, exerciseId }: { lessonId: string; exerciseId: string }) {
  const { review, state } = useAuth();
  if (state.kind !== 'signedIn') return null;
  if (!ports) {
    ports = previewPorts(review, COURSE_ID, {
      createObjectURL: (b) => `blob:${(b as unknown as { tag: string }).tag}`,
    });
    const p = packLesson(lessonId);
    let s = createLessonSession(p.lesson, p.exercises);
    for (const id of p.lesson.exerciseIds.slice(0, p.lesson.exerciseIds.indexOf(exerciseId)))
      s = s.submit(id, 'correct');
    void ports.attempts.saveAttempt(lessonId, { session: s.serialize(), answers: [] });
  }
  return (
    <LessonRunner
      lessonId={lessonId}
      ports={ports}
      navigation={{ onFinish: () => {}, onClose: () => {}, onToDownloads: () => {} }}
    />
  );
}

beforeEach(() => {
  window.sessionStorage.clear();
  ports = undefined;
});

describe('every exercise type renders in the preview (react-native-web)', () => {
  it.each(cases)('$type ($exerciseId)', async ({ type, lessonId, exerciseId }) => {
    withConsoleToken();
    const bridge = fakeBridge({
      'GET /config': CONFIG,
      'GET /session': ok(REVIEWER),
      ...previewRoutes(),
    });
    render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <ThemeProvider>
          <ConsoleI18nProvider>
            <AuthProvider deps={{ fetch: bridge.fetch, makeAuthClient: () => fakeAuthClient() }}>
              <Runner lessonId={lessonId} exerciseId={exerciseId} />
            </AuthProvider>
          </ConsoleI18nProvider>
        </ThemeProvider>
      </SafeAreaProvider>,
    );
    await screen.findByRole('progressbar', {}, { timeout: 10_000 });
    await new Promise((r) => setTimeout(r, 50));
    const saved = (await ports!.attempts.loadAttempt(lessonId))!.session as {
      skipped: { exerciseId: string; reason: string }[];
    };
    const skipped = saved.skipped.find((s) => s.exerciseId === exerciseId);
    if (SPEAKING.has(type)) {
      // Speaking is off: the exercise is not played (replaced, or left out with no penalty).
      expect(skipped?.reason ?? 'replaced').not.toBe('mediaFailure');
    } else {
      expect(skipped).toBeUndefined();
    }
    await waitFor(() => expect(bridge.calls.filter((c) => c.method !== 'GET')).toEqual([]));
  });
});
